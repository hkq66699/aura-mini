// 小程序专用的数据入口：替代 src/data/index.js（那里用了 Vite 的 import.meta.glob / import.meta.env）。
// 只包含配香引擎和列表需要的轻量索引；图片地址、详情长文本由小程序侧自己处理（lib/util.js、pkg-perfume/data/detail.js）。
import raw from '../../src/data/generated/lite.json'

const ACCORD_ZH = {
  woody: '木质', citrus: '柑橘', floral: '花香', amber: '琥珀', jasmine: '茉莉', rose: '玫瑰',
  aromatic: '芳香', musky: '麝香', vanilla: '香草', 'warm spicy': '温暖辛香', fruity: '果香',
  green: '绿叶', gourmand: '美食调', leather: '皮革', chypre: '西普', oud: '沉香', smoky: '烟熏',
  powdery: '粉感', watery: '水生', tobacco: '烟草', aldehydic: '醛香',
}

for (const it of raw.items) {
  it.ae = it.ae || []
  it.a = it.ae.map((a) => ACCORD_ZH[a] || a)
}

export const DATA = raw
export const ITEMS = raw.items
export const BY_KEY = new Map(ITEMS.map((it) => [it.k, it]))
export const INDEX_OF = new Map(ITEMS.map((it, i) => [it.k, i]))

export function genderZh(g) {
  return g === 'men' ? '男士' : g === 'women' ? '女士' : g === 'unisex' ? '中性' : ''
}
