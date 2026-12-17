import raw from './perfumes.json'

export const DATA = raw
export const ITEMS = raw.items
export const BY_KEY = new Map(ITEMS.map((it) => [it.k, it]))
export const INDEX_OF = new Map(ITEMS.map((it, i) => [it.k, i]))

export function imgUrl(item) {
  if (!item || !item.img) return ''
  return `${import.meta.env.BASE_URL}${item.img}`
}

export function genderZh(g) {
  return g === 'men' ? '男士' : g === 'women' ? '女士' : g === 'unisex' ? '中性' : ''
}