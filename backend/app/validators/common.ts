import vine from '@vinejs/vine'

export const color = () => vine.string().regex(/^[0-9a-fA-F]{6}$/).optional()
export const optText = (max: number) => vine.string().trim().maxLength(max).nullable().optional()
export const id = () => vine.number().positive().withoutDecimals()
export const optId = () => id().nullable().optional()
export const uHeight = () => vine.number().min(0).max(100).decimal([0, 1])
