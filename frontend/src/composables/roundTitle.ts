const MONTHS_FR = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']

/**
 * Titre d'une ronde côté utilisateur : « MBT1 - Pleumeleuc - Ronde d'Octobre 2026 ». Le mois et l'année viennent de l'échéance (AAAA-MM-JJ),
 * lue telle quelle pour éviter tout décalage de fuseau horaire ; sans échéance exploitable, on retombe sur le libellé du serveur.
 */
export function roundTitle(siteName: string | null | undefined, dueDate: string | null | undefined, fallbackLabel: string): string {
  const month = MONTHS_FR[Number(String(dueDate ?? '').slice(5, 7)) - 1]
  const year = String(dueDate ?? '').slice(0, 4)
  const label = month ? `Ronde ${/^[AEIOUYH]/.test(month) ? `d'${month}` : `de ${month}`} ${year}` : fallbackLabel
  return siteName ? `${siteName} - ${label}` : label
}
