// Export d'une baie (vue élévation) en PNG / JPEG / SVG / PDF.
// Reconstruit un SVG autonome (couleurs fixées, pas de classes Tailwind) à partir des mêmes fonctions
// de géométrie que l'affichage à l'écran (composables/rackLayout.ts), pour un rendu toujours fidèle.
// Les photos d'équipement sont intégrées en base64 : le fichier exporté reste lisible seul, sans dépendre du serveur.
import { api } from '@/api/client'
import { RACK_H, RACK_LABEL, RACK_W, rackRows, yOf, onFaceDevices, textColorOn } from '@/composables/rackLayout'

export type ExportFormat = 'png' | 'jpeg' | 'svg' | 'pdf'
export type ExportView = 'both' | 'front' | 'rear'
export type ExportBackground = 'black' | 'white' | 'transparent'

export interface RackExportOptions {
  format: ExportFormat
  view: ExportView
  background: ExportBackground
  displayMode: 'both' | 'image' | 'label'
}

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

async function fetchDeviceImageDataUrl(deviceId: number, face: 'front' | 'rear'): Promise<string | null> {
  try {
    const res = await fetch(`/api/devices/${deviceId}/image/${face}`, { credentials: 'same-origin' })
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

function buildFaceGroup(data: any, face: 'front' | 'rear', displayMode: RackExportOptions['displayMode'], images: Record<string, string>) {
  const rack = data.rack
  const rows = rackRows(data)
  const titleH = 22
  const gridH = rows.length * RACK_H + 2
  const width = RACK_W + RACK_LABEL * 2
  const height = gridH + titleH
  const y = (pos: number, h: number) => yOf(rack, pos, h) + titleH

  const onFace = onFaceDevices(data, face)
  const mine = onFace.filter((d: any) => d.face === face)
  const shadow = onFace.filter((d: any) => d.face !== face)

  let s = ''
  s += `<text x="${width / 2}" y="14" text-anchor="middle" font-size="12" font-weight="700" fill="#334155">${face === 'front' ? 'Avant' : 'Arrière'}</text>`
  s += `<rect x="${RACK_LABEL}" y="${titleH}" width="${RACK_W}" height="${gridH}" fill="#f1f5f9" stroke="#475569" stroke-width="2" />`
  rows.forEach((u, i) => {
    const ry = i * RACK_H + titleH
    s += `<rect x="${RACK_LABEL}" y="${ry + 1}" width="${RACK_W}" height="${RACK_H}" fill="#ffffff" stroke="#e2e8f0" />`
    s += `<text x="${RACK_LABEL - 6}" y="${ry + RACK_H / 2 + 5}" text-anchor="end" font-size="10" fill="#64748b">${u}</text>`
    s += `<text x="${RACK_LABEL + RACK_W + 6}" y="${ry + RACK_H / 2 + 5}" font-size="10" fill="#64748b">${u}</text>`
  })
  for (const r of data.reservations) {
    for (const u of r.units) {
      s += `<rect x="${RACK_LABEL + 1}" y="${y(u, 1) + 1}" width="${RACK_W - 2}" height="${RACK_H - 1}" fill="#fef3c7" stroke="#f59e0b" />`
    }
  }
  for (const d of shadow) {
    s += `<rect x="${RACK_LABEL + 1}" y="${y(d.position, d.u_height) + 1}" width="${RACK_W - 2}" height="${d.u_height * RACK_H - 1}" fill="#e2e8f0" stroke="#94a3b8" stroke-dasharray="4 3" opacity="0.9" />`
    const simg = images[`${d.id}:${face}`]
    if (simg) s += `<image href="${simg}" x="${RACK_LABEL + 1}" y="${y(d.position, d.u_height) + 1}" width="${RACK_W - 2}" height="${d.u_height * RACK_H - 1}" preserveAspectRatio="xMidYMid slice" />`
  }
  for (const d of mine) {
    const by = y(d.position, d.u_height)
    const bh = d.u_height * RACK_H - 1
    s += `<rect x="${RACK_LABEL + 1}" y="${by + 1}" width="${RACK_W - 2}" height="${bh}" fill="#${d.role_color}" stroke="#0f172a" stroke-opacity="0.5" rx="2" />`
    const img = images[`${d.id}:${face}`]
    const showImg = displayMode !== 'label' && !!img
    const showLbl = displayMode !== 'image' || !img
    if (showImg) {
      s += `<image href="${img}" x="${RACK_LABEL + 1}" y="${by + 1}" width="${RACK_W - 2}" height="${bh}" preserveAspectRatio="xMidYMid slice" />`
    }
    if (showLbl) {
      const fill = showImg ? '#ffffff' : textColorOn(d.role_color)
      const stroke = showImg ? `paint-order="stroke" stroke="rgba(15,23,42,0.75)" stroke-width="3" stroke-linejoin="round"` : ''
      s += `<text x="${RACK_LABEL + RACK_W / 2}" y="${by + Math.min(d.u_height * RACK_H, RACK_H) / 2 + 5}" text-anchor="middle" font-size="11" font-weight="600" fill="${fill}" ${stroke}>${escapeXml(d.name ?? d.kind)}</text>`
    }
  }
  return { markup: s, width, height }
}

async function buildExportSvg(data: any, opts: RackExportOptions): Promise<{ svgText: string; width: number; height: number }> {
  const faces: ('front' | 'rear')[] = opts.view === 'both' ? ['front', 'rear'] : [opts.view]

  const images: Record<string, string> = {}
  if (opts.displayMode !== 'label') {
    for (const face of faces) {
      for (const d of onFaceDevices(data, face)) { // y compris les silhouettes pleine profondeur : on y affiche l'image de cette face
        if (!d[`${face}_image`]) continue
        const key = `${d.id}:${face}`
        if (key in images) continue
        const url = await fetchDeviceImageDataUrl(d.id, face)
        if (url) images[key] = url
      }
    }
  }

  const groups = faces.map((f) => buildFaceGroup(data, f, opts.displayMode, images))
  const gap = 24
  const margin = 16
  const width = groups.reduce((s, g) => s + g.width, 0) + gap * (groups.length - 1) + margin * 2
  const height = Math.max(...groups.map((g) => g.height)) + margin * 2

  let x = margin
  let inner = ''
  for (const g of groups) {
    inner += `<g transform="translate(${x},${margin})">${g.markup}</g>`
    x += g.width + gap
  }

  const bg = opts.background === 'transparent' ? '' : `<rect x="0" y="0" width="${width}" height="${height}" fill="${opts.background === 'black' ? '#000000' : '#ffffff'}" />`
  const svgText =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${bg}${inner}</svg>`
  return { svgText, width, height }
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error("Impossible de générer l'image."))
    img.src = src
  })
}

interface Company { has_logo?: boolean; logo_version?: number | null; name: string | null; address: string | null; postal_code: string | null; city: string | null; country: string | null; phone: string | null; email: string | null; website: string | null; registration: string | null }

/** Lignes de coordonnées de la société pour l'en-tête du PDF (vide si rien n'est renseigné dans Administration › Société). */
function companyBlock(c: Company | null): { name: string | null; lines: string[] } {
  if (!c) return { name: null, lines: [] }
  const lines: string[] = []
  if (c.address) lines.push(...c.address.split(/\r?\n/).map((l) => l.trim()).filter(Boolean))
  const town = [c.postal_code, c.city].filter(Boolean).join(' ')
  if (town) lines.push(town)
  if (c.country) lines.push(c.country)
  const contact = [c.phone ? `Tél. ${c.phone}` : '', c.email, c.website].filter(Boolean).join(' · ')
  if (contact) lines.push(contact)
  if (c.registration) lines.push(c.registration)
  return { name: c.name || null, lines }
}

/** Logo de la société en PNG (dataURL) à sa taille d'origine ; null si indisponible (l'export continue sans). */
async function loadLogo(version?: number | null): Promise<{ dataUrl: string; width: number; height: number } | null> {
  try {
    const res = await fetch(`/api/company/logo?v=${version ?? ''}`, { credentials: 'same-origin' })
    if (!res.ok) return null
    const url = URL.createObjectURL(await res.blob())
    try {
      const img = await loadImage(url)
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      c.getContext('2d')?.drawImage(img, 0, 0)
      return { dataUrl: c.toDataURL('image/png'), width: img.naturalWidth, height: img.naturalHeight }
    } finally {
      URL.revokeObjectURL(url)
    }
  } catch {
    return null
  }
}

/** Génère et télécharge l'export choisi. `filenameBase` sans extension. */
export async function exportRack(data: any, opts: RackExportOptions, filenameBase: string): Promise<void> {
  const { svgText, width, height } = await buildExportSvg(data, opts)

  if (opts.format === 'svg') {
    downloadBlob(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }), `${filenameBase}.svg`)
    return
  }

  const scale = 2 // netteté sur les écrans haute densité
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Rendu impossible sur cet appareil.')
  ctx.scale(scale, scale)
  // Le JPEG n'a pas de canal alpha : on garantit un fond opaque même si "transparent" avait été choisi.
  if (opts.format === 'jpeg') {
    ctx.fillStyle = opts.background === 'black' ? '#000000' : '#ffffff'
    ctx.fillRect(0, 0, width, height)
  }

  const svgUrl = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = await loadImage(svgUrl)
    ctx.drawImage(img, 0, 0, width, height)
  } finally {
    URL.revokeObjectURL(svgUrl)
  }

  if (opts.format === 'pdf') {
    const { jsPDF } = await import('jspdf')
    // En-tête : société (Administration › Société) à gauche, baie et date d'export à droite. Sans société renseignée, page = image seule.
    const raw = await api.get<Company>('/company').catch(() => null)
    const company = companyBlock(raw)
    const logo = raw?.has_logo ? await loadLogo(raw.logo_version) : null
    const hasHeader = !!company.name || company.lines.length > 0 || !!logo
    const LINE = 13
    const PAD = 18
    const logoH = logo ? logo.height + 8 : 0
    const headerH = hasHeader ? PAD * 2 + logoH + (company.name ? 20 : 0) + company.lines.length * LINE : 0
    const pageW = hasHeader ? Math.max(width, 520) : width
    const pageH = height + headerH
    const pdf = new jsPDF({ orientation: pageW >= pageH ? 'landscape' : 'portrait', unit: 'px', format: [pageW, pageH] })
    if (hasHeader) {
      let y = PAD + 10
      if (logo) {
        pdf.addImage(logo.dataUrl, 'PNG', PAD, PAD, logo.width, logo.height)
        y += logoH
      }
      pdf.setTextColor(30, 41, 59)
      if (company.name) {
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(13)
        pdf.text(company.name, PAD, y)
        y += 20
      }
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(8.5)
      pdf.setTextColor(71, 85, 105)
      for (const line of company.lines) {
        pdf.text(line, PAD, y)
        y += LINE
      }
      const site = data?.rack?.site?.name ? `${data.rack.site.name} - ` : ''
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(10)
      pdf.setTextColor(30, 41, 59)
      pdf.text(`${site}${data?.rack?.name ?? ''}`, pageW - PAD, PAD + 10, { align: 'right' })
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(8.5)
      pdf.setTextColor(100, 116, 139)
      pdf.text(`Export du ${new Date().toLocaleDateString('fr-FR')}`, pageW - PAD, PAD + 24, { align: 'right' })
      pdf.setDrawColor(203, 213, 225)
      pdf.line(PAD, headerH - 4, pageW - PAD, headerH - 4)
    }
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', (pageW - width) / 2, headerH, width, height)
    pdf.save(`${filenameBase}.pdf`)
    return
  }

  const mime = opts.format === 'jpeg' ? 'image/jpeg' : 'image/png'
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Échec de l'export."))), mime, opts.format === 'jpeg' ? 0.95 : undefined)
  )
  downloadBlob(blob, `${filenameBase}.${opts.format}`)
}
