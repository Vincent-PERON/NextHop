import { createPublicKey, createDecipheriv, verify } from "node:crypto";

/**
 * Cœur du système de licence : vérification pure (aucune dépendance à AdonisJS ni à la base).
 * Ce fichier est volontairement autonome (seul `node:crypto` est importé) pour pouvoir être
 * compilé en bytecode V8 à part (voir scripts/protect-build.mjs) : dans l'image livrée, il n'existe
 * plus qu'en `license_core.jsc`, sans source JavaScript lisible. Le chargement se fait dans
 * #services/license.
 *
 * L'outil de génération (clé privée incluse) vit volontairement HORS de ce dépôt — voir
 * ../nexthop-license-tool/ sur la machine de l'éditeur, jamais ici, jamais déployé avec l'application.
 *
 * Protection réelle contre la falsification : la signature Ed25519, vérifiée avec la clé PUBLIQUE
 * ci-dessous (sans risque à committer). La clé privée correspondante ne doit jamais exister dans ce
 * dépôt ni dans l'image déployée — sans elle, personne ne peut forger ou prolonger une licence.
 *
 * AES_KEY_HEX n'apporte que de la CONFIDENTIALITÉ (empêcher la lecture en clair du contenu d'un
 * fichier .lic) : comme elle est embarquée dans l'application, elle est en théorie extractible par
 * quelqu'un ayant accès à l'image déployée — ce n'est PAS un mécanisme de sécurité contre la
 * contrefaçon. Doit rester identique à la constante de même nom dans generate-license.mjs.
 *
 * Le bytecode n'est pas du chiffrement : il rend la lecture et la modification du code
 * nettement plus coûteuses, il ne les rend pas impossibles.
 */
const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAQWSQYLlCjsKiy3bokKKZ1A1usJBmsVc6ySp+Xpr/nTg=
-----END PUBLIC KEY-----`;
const AES_KEY_HEX =
  "607b96e0fd60ea7338c52a9c26577bb2622da969f569a43fb33cb95aa20d5055";

// `phpipam_import` est distinct de `modules` : permet de vendre l'import phpIPAM à l'acte (usage
// unique, migration) sans débloquer les autres modules (PABX, Fibre). `modules` reste suffisant
// pour couvrir aussi l'import — voir #services/modules (phpipamImportLicensed).
// `rack_inspection` (ronde des baies) est lui aussi indépendant de `modules` : métier différent
// (inspection physique), jamais débloqué automatiquement par une licence « modules ».
// `exploitation` (registre des modifications réseau, puis suivi d'exploitation) est de même indépendant : métier différent.
export const LICENSE_FEATURES = [
  "modules",
  "ldap_sso",
  "phpipam_import",
  "rack_inspection",
  "exploitation",
] as const;
export type LicenseFeature = (typeof LICENSE_FEATURES)[number];

export interface LicensePayload {
  id: string;
  customerName: string;
  features: LicenseFeature[];
  issuedAt: string;
  expiresAt: string;
  /** Identifiant d'installation (voir #services/instance) pour lequel la licence a été émise. Absent = licence non liée (anciennes licences). */
  instanceId?: string;
}

export type VerifyResult =
  | { valid: true; payload: LicensePayload }
  | { valid: false; reason: string };

function isLicenseFeature(v: unknown): v is LicenseFeature {
  return (
    typeof v === "string" && (LICENSE_FEATURES as readonly string[]).includes(v)
  );
}

/** Fabrique un vérificateur pour une paire (clé publique, clé AES) donnée — sert aussi aux tests, avec leurs propres clés. */
export function makeVerifier(publicKeyPem: string, aesKeyHex: string) {
  const publicKey = createPublicKey(publicKeyPem);
  const aesKey = Buffer.from(aesKeyHex, "hex");

  /**
   * Décode, vérifie la signature, déchiffre puis contrôle la liaison à l'installation d'un blob `.lic`
   * brut. N'exécute jamais rien : ne fait que lire des données.
   */
  return function verifyRaw(raw: string, instanceId: string): VerifyResult {
    let envelope: {
      v?: number;
      iv?: string;
      ciphertext?: string;
      authTag?: string;
      sig?: string;
    };
    try {
      envelope = JSON.parse(
        Buffer.from(raw.trim(), "base64url").toString("utf8"),
      );
    } catch {
      return { valid: false, reason: "Fichier de licence illisible." };
    }
    if (
      !envelope ||
      envelope.v !== 1 ||
      !envelope.iv ||
      !envelope.ciphertext ||
      !envelope.authTag ||
      !envelope.sig
    ) {
      return { valid: false, reason: "Format de licence non reconnu." };
    }

    let iv: Buffer, ciphertext: Buffer, authTag: Buffer, sig: Buffer;
    try {
      iv = Buffer.from(envelope.iv, "base64");
      ciphertext = Buffer.from(envelope.ciphertext, "base64");
      authTag = Buffer.from(envelope.authTag, "base64");
      sig = Buffer.from(envelope.sig, "base64");
    } catch {
      return { valid: false, reason: "Format de licence non reconnu." };
    }

    // Signature vérifiée AVANT tout déchiffrement : une licence altérée n'est jamais traitée plus loin.
    const signed = Buffer.concat([iv, ciphertext, authTag]);
    let signatureOk: boolean;
    try {
      signatureOk = verify(null, signed, publicKey, sig);
    } catch {
      signatureOk = false;
    }
    if (!signatureOk)
      return {
        valid: false,
        reason: "Signature invalide : licence falsifiée ou corrompue.",
      };

    let plain: string;
    try {
      const decipher = createDecipheriv("aes-256-gcm", aesKey, iv);
      decipher.setAuthTag(authTag);
      plain = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      return {
        valid: false,
        reason: "Licence illisible (déchiffrement impossible).",
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(plain);
    } catch {
      return { valid: false, reason: "Contenu de licence illisible." };
    }
    const p = parsed as Partial<LicensePayload>;
    if (
      typeof p.id !== "string" ||
      typeof p.customerName !== "string" ||
      !p.customerName.trim() ||
      !Array.isArray(p.features) ||
      !p.features.every(isLicenseFeature) ||
      typeof p.issuedAt !== "string" ||
      Number.isNaN(Date.parse(p.issuedAt)) ||
      typeof p.expiresAt !== "string" ||
      Number.isNaN(Date.parse(p.expiresAt)) ||
      (p.instanceId !== undefined && typeof p.instanceId !== "string")
    ) {
      return { valid: false, reason: "Contenu de licence invalide." };
    }

    // Liaison à l'installation : une licence émise pour une autre installation est refusée, même signée.
    if (p.instanceId !== undefined && p.instanceId !== instanceId) {
      return {
        valid: false,
        reason:
          "Licence émise pour une autre installation (identifiant d'installation différent).",
      };
    }

    return { valid: true, payload: p as LicensePayload };
  };
}

export const verifyRaw = makeVerifier(PUBLIC_KEY_PEM, AES_KEY_HEX);

export function isExpired(payload: LicensePayload): boolean {
  return Date.now() > Date.parse(payload.expiresAt);
}
