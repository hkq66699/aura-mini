// AURA 配香引擎（小程序纯前端版）：把主项目 stylist_api.py 的打分逻辑完整搬到浏览器。
// 数据：1000 支热门香水（来自 37,805 条中文香库），全部带压缩后的真实瓶身图。
import { DATA, ITEMS, BY_KEY, INDEX_OF } from '../data/index.js'

export const ACCORD_LIST = [
  'woody', 'citrus', 'floral', 'amber', 'jasmine', 'rose', 'aromatic', 'musky', 'vanilla',
  'warm spicy', 'fruity', 'green', 'gourmand', 'leather', 'chypre', 'oud', 'smoky',
  'powdery', 'watery', 'tobacco', 'aldehydic',
]
export const ACCORD_INDEX = Object.fromEntries(ACCORD_LIST.map((a, i) => [a, i]))
export const ACCORD_ZH = {
  woody: '木质', citrus: '柑橘', floral: '花香', amber: '琥珀', jasmine: '茉莉', rose: '玫瑰',
  aromatic: '芳香', musky: '麝香', vanilla: '香草', 'warm spicy': '温暖辛香', fruity: '果香',
  green: '绿叶', gourmand: '美食调', leather: '皮革', chypre: '西普', oud: '沉香', smoky: '烟熏',
  powdery: '粉感', watery: '水生', tobacco: '烟草', aldehydic: '醛香',
}
const POS_W = [1.0, 0.82, 0.66, 0.52, 0.4]

export const STYLES = ['极简通勤', '商务休闲', '正式礼服', '法式优雅', '温柔知性', '甜美少女', '冷感街头', '运动休闲', '学院风', '复古文艺', '度假风', '新中式', '老钱风', '酷感暗黑', '森系自然']
export const PALETTES = ['黑白灰', '大地色', '柔和浅色', '莫兰迪灰调', '高饱和亮色', '撞色混搭']
export const TONES = ['冷', '中性', '暖']
export const SEASONS = ['春', '夏', '秋', '冬', '四季皆宜']
export const OCCASIONS = ['通勤', '约会', '休闲', '正式', '运动', '派对夜场', '度假', '校园', '居家']
export const MATERIALS = ['皮革', '牛仔', '针织', '棉麻', '丝绸缎面', '羊毛呢料', '西装面料', '雪纺纱', '运动面料', '金属亮片', '毛绒毛皮', '其他']
export const MOODS = ['清冷', '利落', '酷感', '飒爽', '甜酷', '温柔', '松弛', '复古', '文艺', '活力', '俏皮', '性感', '神秘', '慵懒', '精致', '高级感', '自然']
export const FORMALITY_LABELS = ['居家 / 运动', '休闲日常', '通勤 / 约会', '商务 / 晚宴', '礼服 / 红毯']

const STYLE_WEIGHTS = {
  '极简通勤': { woody: 1.0, citrus: 1.0, musky: 0.9, green: 0.7, aromatic: 0.8, aldehydic: 0.4 },
  '商务休闲': { woody: 1.0, citrus: 0.8, aromatic: 0.8, musky: 0.7, amber: 0.6, leather: 0.4 },
  '正式礼服': { floral: 1.0, rose: 0.8, amber: 0.8, musky: 0.7, powdery: 0.7, woody: 0.6 },
  '法式优雅': { floral: 1.0, rose: 0.8, powdery: 0.7, musky: 0.8, amber: 0.6, vanilla: 0.5 },
  '温柔知性': { musky: 1.0, floral: 0.9, powdery: 0.7, woody: 0.6, vanilla: 0.5, rose: 0.5 },
  '甜美少女': { fruity: 1.0, floral: 0.9, vanilla: 0.8, gourmand: 0.7, citrus: 0.5, rose: 0.5 },
  '冷感街头': { leather: 1.0, smoky: 0.9, woody: 0.9, aromatic: 0.7, oud: 0.6, citrus: 0.4 },
  '运动休闲': { citrus: 1.0, watery: 0.9, green: 0.8, aromatic: 0.7, musky: 0.5 },
  '学院风': { citrus: 0.9, green: 0.8, floral: 0.7, musky: 0.7, woody: 0.5, fruity: 0.5 },
  '复古文艺': { amber: 0.9, woody: 0.9, powdery: 0.8, rose: 0.7, chypre: 0.7, 'warm spicy': 0.6, tobacco: 0.5 },
  '度假风': { citrus: 1.0, floral: 0.8, watery: 0.8, green: 0.7, fruity: 0.7, vanilla: 0.4 },
  '新中式': { woody: 1.0, floral: 0.7, smoky: 0.7, musky: 0.6, green: 0.6, amber: 0.5, powdery: 0.4 },
  '老钱风': { woody: 1.0, amber: 0.8, leather: 0.6, powdery: 0.7, musky: 0.6, chypre: 0.6 },
  '酷感暗黑': { leather: 1.0, smoky: 1.0, oud: 0.9, tobacco: 0.7, woody: 0.8, 'warm spicy': 0.6 },
  '森系自然': { green: 1.0, woody: 0.9, aromatic: 0.8, citrus: 0.6, musky: 0.5, floral: 0.4 },
}
const PALETTE_WEIGHTS = {
  '黑白灰': { woody: 0.8, musky: 0.7, leather: 0.6, aromatic: 0.6, smoky: 0.5, citrus: 0.5 },
  '大地色': { amber: 0.9, woody: 0.9, 'warm spicy': 0.7, leather: 0.6, vanilla: 0.5, tobacco: 0.5 },
  '柔和浅色': { musky: 0.9, floral: 0.9, powdery: 0.7, citrus: 0.5, vanilla: 0.4 },
  '莫兰迪灰调': { musky: 0.8, powdery: 0.8, woody: 0.6, green: 0.5, floral: 0.5, aldehydic: 0.4 },
  '高饱和亮色': { citrus: 0.9, fruity: 0.9, gourmand: 0.6, floral: 0.8, vanilla: 0.5 },
  '撞色混搭': { aromatic: 0.8, 'warm spicy': 0.7, fruity: 0.7, amber: 0.6, leather: 0.5, floral: 0.5 },
}
const TONE_WEIGHTS = {
  '冷': { citrus: 0.7, watery: 0.7, green: 0.6, aromatic: 0.6, musky: 0.5, smoky: 0.4, woody: 0.4 },
  '暖': { amber: 0.8, vanilla: 0.7, 'warm spicy': 0.7, gourmand: 0.5, woody: 0.5, tobacco: 0.4, rose: 0.3 },
  '中性': { woody: 0.4, musky: 0.4, floral: 0.3 },
}
const MATERIAL_WEIGHTS = {
  '皮革': { leather: 1.2, smoky: 0.6, woody: 0.5 },
  '牛仔': { citrus: 0.6, aromatic: 0.6, green: 0.5, musky: 0.4 },
  '针织': { musky: 0.8, vanilla: 0.6, powdery: 0.4, woody: 0.5 },
  '棉麻': { green: 0.7, citrus: 0.6, aromatic: 0.6, musky: 0.5 },
  '丝绸缎面': { floral: 0.8, rose: 0.6, musky: 0.6, amber: 0.5, powdery: 0.5 },
  '羊毛呢料': { woody: 0.8, amber: 0.6, 'warm spicy': 0.5, tobacco: 0.4 },
  '西装面料': { woody: 0.7, aromatic: 0.6, citrus: 0.5, leather: 0.4 },
  '雪纺纱': { floral: 0.8, musky: 0.6, powdery: 0.5, citrus: 0.4 },
  '运动面料': { citrus: 0.8, watery: 0.7, green: 0.5, aromatic: 0.4 },
  '金属亮片': { floral: 0.5, amber: 0.5, gourmand: 0.4, leather: 0.5, smoky: 0.5 },
  '毛绒毛皮': { musky: 0.7, vanilla: 0.6, amber: 0.6, leather: 0.5, powdery: 0.4 },
  '其他': {},
}
const SEASON_WEIGHTS = {
  '春': { floral: 0.8, green: 0.7, citrus: 0.6, musky: 0.5 },
  '夏': { citrus: 1.0, watery: 0.9, green: 0.7, aromatic: 0.5, musky: 0.4 },
  '秋': { woody: 0.8, amber: 0.7, 'warm spicy': 0.6, chypre: 0.4, rose: 0.4 },
  '冬': { amber: 0.9, vanilla: 0.8, gourmand: 0.7, woody: 0.7, 'warm spicy': 0.6, tobacco: 0.5 },
  '四季皆宜': { woody: 0.3, musky: 0.3, citrus: 0.3, floral: 0.3 },
}
const OCCASION_WEIGHTS = {
  '通勤': { citrus: 0.7, green: 0.6, woody: 0.6, musky: 0.6, aromatic: 0.5, floral: 0.3 },
  '约会': { floral: 0.8, rose: 0.6, amber: 0.7, vanilla: 0.5, musky: 0.6, fruity: 0.4 },
  '休闲': { citrus: 0.6, woody: 0.5, green: 0.5, fruity: 0.5, musky: 0.4 },
  '正式': { floral: 0.7, woody: 0.6, amber: 0.6, rose: 0.5, powdery: 0.5, musky: 0.5 },
  '运动': { citrus: 0.9, watery: 0.8, green: 0.6, aromatic: 0.5 },
  '派对夜场': { amber: 0.7, gourmand: 0.6, leather: 0.5, oud: 0.5, 'warm spicy': 0.6, vanilla: 0.5, smoky: 0.4 },
  '度假': { citrus: 0.8, watery: 0.7, floral: 0.6, green: 0.5, fruity: 0.5, vanilla: 0.3 },
  '校园': { citrus: 0.7, green: 0.6, floral: 0.5, musky: 0.5, fruity: 0.4 },
  '居家': { musky: 0.7, vanilla: 0.5, powdery: 0.4, green: 0.4, citrus: 0.3 },
}
const OCCASION_NEG = {
  '通勤': { oud: 0.8, leather: 0.5, tobacco: 0.4, gourmand: 0.3, smoky: 0.3 },
  '运动': { oud: 0.6, leather: 0.5, amber: 0.5, gourmand: 0.5, vanilla: 0.5, smoky: 0.5, tobacco: 0.5 },
  '校园': { oud: 0.5, leather: 0.4, tobacco: 0.4, smoky: 0.3 },
  '居家': { oud: 0.4, leather: 0.3, smoky: 0.3 },
}
const MOOD_WEIGHTS = {
  '清冷': { citrus: 0.5, woody: 0.6, smoky: 0.5, musky: 0.5, watery: 0.4, green: 0.4 },
  '利落': { woody: 0.6, aromatic: 0.6, citrus: 0.5, leather: 0.4, green: 0.4 },
  '酷感': { leather: 0.8, smoky: 0.7, woody: 0.6, aromatic: 0.4 },
  '飒爽': { woody: 0.6, leather: 0.5, aromatic: 0.5, citrus: 0.4 },
  '甜酷': { fruity: 0.7, leather: 0.5, floral: 0.5, vanilla: 0.5, gourmand: 0.4 },
  '温柔': { musky: 0.7, floral: 0.7, powdery: 0.5, vanilla: 0.4 },
  '松弛': { musky: 0.6, green: 0.5, woody: 0.4, citrus: 0.4 },
  '复古': { amber: 0.6, rose: 0.5, chypre: 0.6, powdery: 0.5, woody: 0.4, tobacco: 0.4 },
  '文艺': { woody: 0.5, powdery: 0.5, floral: 0.4, green: 0.4, rose: 0.3 },
  '活力': { citrus: 0.7, fruity: 0.6, green: 0.4, watery: 0.4 },
  '俏皮': { fruity: 0.7, citrus: 0.5, gourmand: 0.4, floral: 0.4 },
  '性感': { amber: 0.7, musky: 0.7, vanilla: 0.5, rose: 0.5, leather: 0.5, 'warm spicy': 0.5 },
  '神秘': { oud: 0.8, smoky: 0.7, amber: 0.6, 'warm spicy': 0.5, leather: 0.4 },
  '慵懒': { musky: 0.7, vanilla: 0.6, amber: 0.5, woody: 0.4, powdery: 0.4 },
  '精致': { floral: 0.6, musky: 0.6, powdery: 0.5, woody: 0.5, amber: 0.5 },
  '高级感': { woody: 0.6, amber: 0.5, powdery: 0.5, leather: 0.5, musky: 0.4 },
  '自然': { green: 0.7, woody: 0.5, aromatic: 0.6, citrus: 0.5 },
}
const FORMALITY_WEIGHTS = {
  casual: { citrus: 0.4, green: 0.4, watery: 0.3, fruity: 0.3, aromatic: 0.3 },
  mid: { woody: 0.2, musky: 0.2, citrus: 0.2 },
  formal: { floral: 0.5, amber: 0.5, rose: 0.4, powdery: 0.4, woody: 0.4, musky: 0.4 },
}

export const PRESETS = [
  {
    id: 'commute', name: '黑白灰通勤', desc: '利落 · 不甜', emoji: '🖤',
    profile: { style: { primary: '极简通勤', secondary: ['商务休闲'] }, colors: { palette: '黑白灰', tone: '冷' }, season: '四季皆宜', occasions: ['通勤'], formality: 3, materials: ['西装面料'], mood_keywords: ['利落', '清冷'], outfit_summary: '黑白灰利落通勤穿搭，干净不甜' },
  },
  {
    id: 'date', name: '法式约会', desc: '柔和 · 有记忆点', emoji: '🤍',
    profile: { style: { primary: '法式优雅', secondary: ['温柔知性'] }, colors: { palette: '柔和浅色', tone: '暖' }, season: '春', occasions: ['约会'], formality: 3, materials: ['丝绸缎面', '雪纺纱'], mood_keywords: ['温柔', '精致'], outfit_summary: '柔和浅色的法式约会穿搭，温柔精致' },
  },
  {
    id: 'weekend', name: '周末松弛', desc: '自然 · 清透', emoji: '🌿',
    profile: { style: { primary: '森系自然', secondary: ['度假风'] }, colors: { palette: '大地色', tone: '中性' }, season: '春', occasions: ['休闲', '度假'], formality: 2, materials: ['棉麻'], mood_keywords: ['松弛', '自然'], outfit_summary: '大地色棉麻周末穿搭，松弛自然' },
  },
  {
    id: 'night', name: '夜场酷感', desc: '皮革 · 神秘', emoji: '🌙',
    profile: { style: { primary: '酷感暗黑', secondary: ['冷感街头'] }, colors: { palette: '黑白灰', tone: '冷' }, season: '秋', occasions: ['派对夜场'], formality: 4, materials: ['皮革'], mood_keywords: ['酷感', '神秘'], outfit_summary: '黑色皮衣夜场穿搭，酷感神秘' },
  },
]

// ---------------------------------------------------------------- 向量与打分
const VEC_CACHE = new Map()
function vecOf(item) {
  let c = VEC_CACHE.get(item.k)
  if (c) return c
  const v = new Float32Array(ACCORD_LIST.length)
  let n2 = 0
  ;(item.ae || []).slice(0, 5).forEach((a, i) => {
    const j = ACCORD_INDEX[a]
    if (j !== undefined && v[j] === 0) {
      v[j] = POS_W[i] || 0.4
      n2 += v[j] * v[j]
    }
  })
  c = { v, norm: Math.sqrt(n2) + 1e-6 }
  VEC_CACHE.set(item.k, c)
  return c
}

function addWeight(pos, table, key, mult) {
  const w = table[key]
  if (!w) return
  for (const a in w) pos[a] = (pos[a] || 0) + w[a] * mult
}

export function targetFromProfile(profile) {
  const pos = {}, neg = {}
  const style = profile.style || {}
  addWeight(pos, STYLE_WEIGHTS, style.primary, 2.4)
  for (const s of style.secondary || []) addWeight(pos, STYLE_WEIGHTS, s, 1.2)
  const colors = profile.colors || {}
  addWeight(pos, PALETTE_WEIGHTS, colors.palette, 1.5)
  addWeight(pos, TONE_WEIGHTS, colors.tone, 1.3)
  addWeight(pos, SEASON_WEIGHTS, profile.season, 1.2)
  for (const occ of profile.occasions || []) {
    addWeight(pos, OCCASION_WEIGHTS, occ, 1.3)
    const negTable = OCCASION_NEG[occ]
    if (negTable) for (const a in negTable) neg[a] = (neg[a] || 0) + negTable[a]
  }
  for (const m of profile.materials || []) addWeight(pos, MATERIAL_WEIGHTS, m, 1.0)
  for (const kw of profile.mood_keywords || []) addWeight(pos, MOOD_WEIGHTS, kw, 0.8)
  const f = Number(profile.formality) || 3
  if (f <= 2) addWeight(pos, FORMALITY_WEIGHTS, 'casual', 1.2)
  else if (f >= 4) addWeight(pos, FORMALITY_WEIGHTS, 'formal', 1.2)
  else addWeight(pos, FORMALITY_WEIGHTS, 'mid', 0.8)
  return { pos, neg }
}

// ---------------------------------------------------------------- 质量分（REC-04）
// 贝叶斯评分：评分人数少的香向全库均分收缩，避免「3 人打 9.8 分」或纯热门霸榜；
// 热门度只计一次且权重很低，给冷门好香留出曝光。
const POP_DEN = Math.log1p(DATA.max_rc || 1)
const RATED = ITEMS.filter((it) => it.r && it.rc)
const BAYES_C = RATED.reduce((s, it) => s + it.r, 0) / (RATED.length || 1)
const BAYES_M = (() => {
  const arr = RATED.map((it) => it.rc).sort((a, b) => a - b)
  return arr.length ? arr[Math.floor(arr.length * 0.25)] : 50
})()
const RC_MEDIAN = (() => {
  const arr = ITEMS.map((it) => it.rc || 0).sort((a, b) => a - b)
  return arr[Math.floor(arr.length / 2)] || 0
})()

export function bayesRating(item) {
  const v = item.rc || 0
  const R = item.r || BAYES_C
  return (v / (v + BAYES_M)) * R + (BAYES_M / (v + BAYES_M)) * BAYES_C
}

function qualityScore(item) {
  const pop = Math.log1p(item.rc || 0) / POP_DEN
  return 0.22 * (bayesRating(item) / 10) + 0.04 * pop
}

// ---------------------------------------------------------------- 偏好向量（REC-02 / REC-05）
// 不喜欢 → 负向惩罚；喜欢、已拥有 → 弱正反馈（喜欢权重低于拥有）
export const DISLIKE_PENALTY = 0.24
const OWNED_BONUS = 0.06
const LIKED_BONUS = 0.035

function cosine(a, an, b, bn) {
  let dot = 0
  for (let j = 0; j < a.length; j++) if (a[j] && b[j]) dot += a[j] * b[j]
  return dot / (an * bn)
}

function aggregate(keys) {
  const agg = new Float32Array(ACCORD_LIST.length)
  const vecs = []
  for (const k of keys || []) {
    const it = BY_KEY.get(k)
    if (!it) continue
    const c = vecOf(it)
    vecs.push(c)
    for (let j = 0; j < agg.length; j++) agg[j] += c.v[j]
  }
  let n2 = 0
  for (let j = 0; j < agg.length; j++) n2 += agg[j] * agg[j]
  return { v: agg, norm: Math.sqrt(n2) + 1e-6, vecs, count: vecs.length }
}

export function buildPrefs({ ownedKeys = [], dislikedKeys = [], likedKeys = [] } = {}) {
  const disliked = new Set(dislikedKeys)
  const owned = new Set(ownedKeys)
  return {
    ownedSet: owned,
    dislikedSet: disliked,
    neg: aggregate(dislikedKeys),
    own: aggregate(ownedKeys.filter((k) => !disliked.has(k))),
    like: aggregate(likedKeys.filter((k) => !disliked.has(k) && !owned.has(k))),
  }
}

// 与「不喜欢」的相似度：取与单支最像的 & 与整体负向量的均值，点掉几支同调香后同类会明显下沉
export function dislikeSimilarity(item, prefs) {
  if (!prefs?.neg?.count) return 0
  const { v, norm } = vecOf(item)
  let maxCos = 0
  for (const d of prefs.neg.vecs) maxCos = Math.max(maxCos, cosine(v, norm, d.v, d.norm))
  const aggCos = cosine(v, norm, prefs.neg.v, prefs.neg.norm)
  return 0.5 * maxCos + 0.5 * aggCos
}

function prefAdjust(item, prefs) {
  if (!prefs) return 0
  const { v, norm } = vecOf(item)
  let adj = 0
  if (prefs.neg.count) adj -= DISLIKE_PENALTY * dislikeSimilarity(item, prefs)
  if (prefs.own.count) adj += OWNED_BONUS * cosine(v, norm, prefs.own.v, prefs.own.norm)
  if (prefs.like.count) adj += LIKED_BONUS * cosine(v, norm, prefs.like.v, prefs.like.norm)
  return adj
}

export function scoreAll(profile, prefs = null) {
  const { pos, neg } = targetFromProfile(profile)
  const t = new Float32Array(ACCORD_LIST.length)
  const p = new Float32Array(ACCORD_LIST.length)
  let tn2 = 0
  for (const a in pos) {
    const j = ACCORD_INDEX[a]
    if (j !== undefined) { t[j] = pos[a]; tn2 += pos[a] * pos[a] }
  }
  const tn = Math.sqrt(tn2) || 1
  let pn2 = 0
  for (const a in neg) {
    const j = ACCORD_INDEX[a]
    if (j !== undefined) { p[j] = neg[a]; pn2 += neg[a] * neg[a] }
  }
  const pn = Math.sqrt(pn2) || 1
  const scores = new Float64Array(ITEMS.length)
  const fits = new Float64Array(ITEMS.length)
  for (let i = 0; i < ITEMS.length; i++) {
    const item = ITEMS[i]
    const { v, norm } = vecOf(item)
    let dot = 0
    for (let j = 0; j < t.length; j++) if (t[j] && v[j]) dot += t[j] * v[j]
    const acc = dot / (norm * tn)
    let pen = 0
    if (pn2 > 0) {
      let pd = 0
      for (let j = 0; j < p.length; j++) if (p[j] && v[j]) pd += p[j] * v[j]
      pen = Math.min(1, Math.max(0, pd / (norm * pn) / 2.5)) * 0.10
    }
    fits[i] = acc
    scores[i] = 0.66 * acc + qualityScore(item) - pen + prefAdjust(item, prefs)
  }
  return { scores, fits, pos, neg }
}

function selectDiverse(pairs, limit, { maxPerBrand = 1, maxPerAccord = 99 } = {}) {
  const picked = [], skipped = [], brands = new Map(), accords = new Map()
  for (const pair of pairs) {
    const brand = pair.item.b || ''
    const main = pair.item.ae?.[0] || ''
    if ((brand && (brands.get(brand) || 0) >= maxPerBrand) || (main && (accords.get(main) || 0) >= maxPerAccord)) {
      skipped.push(pair)
      continue
    }
    brands.set(brand, (brands.get(brand) || 0) + 1)
    accords.set(main, (accords.get(main) || 0) + 1)
    picked.push(pair)
    if (picked.length >= limit) break
  }
  if (picked.length < limit) {
    for (const pair of skipped) {
      picked.push(pair)
      if (picked.length >= limit) break
    }
  }
  return picked
}

// ---------------------------------------------------------------- 契合度（REC-01）
// 不再把每批结果硬映射到 84–94%：改用「穿搭目标香调 × 香水香调」的绝对余弦相似度分档，
// 阈值由 scripts/calibrate_fit.mjs 对 4 组速配 + 2,000 组随机标签离线校准（见 docs），所有来源与批次口径一致。
export const FIT_LEVELS = [
  { min: 0.8, level: 'high', label: '高契合' },
  { min: 0.68, level: 'mid', label: '较契合' },
  { min: -1, level: 'low', label: '可以一试' },
]

export function fitOf(acc) {
  const lv = FIT_LEVELS.find((l) => acc >= l.min) || FIT_LEVELS[FIT_LEVELS.length - 1]
  return { level: lv.level, label: lv.label }
}

function withFit(picked) {
  return picked.map((p) => ({ item: p.item, score: p.score, fit: fitOf(p.fit ?? 0), explore: !!p.explore }))
}

export function reasonFor(profile, item, pos) {
  const hit = (item.ae || []).map((a, idx) => ({ a, s: (pos[a] || 0) * (1.15 - 0.1 * idx) }))
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s)
  const zh = hit.slice(0, 2).map((x) => ACCORD_ZH[x.a] || x.a).join('、')
  const style = profile.style?.primary || '这套'
  const palette = profile.colors?.palette || ''
  const occ = (profile.occasions || []).slice(0, 2).join('、')
  if (zh) {
    const cue = `${style}${palette ? ' · ' + palette : ''}`
    return `${cue} → 命中${zh}香调${occ ? `，也贴${occ}的场合` : ''}。`
  }
  const kws = profile.mood_keywords || []
  return `整体气息与${kws.length ? `“${kws.slice(0, 2).join('、')}”的气质` : `“${style}”的风格`}不冲突，作为备选很稳。`
}

// 结果页 3 支：前 2 支取综合分最高（同品牌最多 1 支），第 3 位留给「小众探索」：
// 契合度不低于第 1 名 85%、评分人数低于全库中位数的高分香；找不到时按综合分补位。
export function matchProfile(profile, { ownedKeys = [], dislikedKeys = [], likedKeys = [] } = {}) {
  const prefs = buildPrefs({ ownedKeys, dislikedKeys, likedKeys })
  const { scores, fits, pos } = scoreAll(profile, prefs)
  const { ownedSet, dislikedSet } = prefs

  // 1) 从我的香水库里挑
  const ownedPairs = []
  for (const k of ownedKeys) {
    const idx = INDEX_OF.get(k)
    if (idx === undefined || dislikedSet.has(k)) continue
    ownedPairs.push({ item: ITEMS[idx], score: scores[idx], fit: fits[idx] })
  }
  ownedPairs.sort((a, b) => b.score - a.score)
  const owned = withFit(selectDiverse(ownedPairs, 3))
    .map((r) => ({ ...r, reason: reasonFor(profile, r.item, pos) }))

  // 2) 全库补 3 支（排除已有和不喜欢，同品牌最多 1 个，同主香调最多 2 个）
  const allPairs = []
  for (let i = 0; i < ITEMS.length; i++) {
    const item = ITEMS[i]
    if (ownedSet.has(item.k) || dislikedSet.has(item.k)) continue
    allPairs.push({ item, score: scores[i], fit: fits[i] })
  }
  allPairs.sort((a, b) => b.score - a.score)
  const pool = allPairs.slice(0, 600)
  const main = selectDiverse(pool, 2, { maxPerAccord: 2 })
  const usedBrands = new Set(main.map((p) => p.item.b))
  const usedKeys = new Set(main.map((p) => p.item.k))
  const topFit = Math.max(...main.map((p) => p.fit), 0)
  let explore = pool.find((p) => !usedKeys.has(p.item.k) && !usedBrands.has(p.item.b)
    && (p.item.rc || 0) < RC_MEDIAN && bayesRating(p.item) >= BAYES_C && p.fit >= topFit * 0.85)
  if (explore) explore = { ...explore, explore: true }
  else explore = selectDiverse(pool.filter((p) => !usedKeys.has(p.item.k) && !usedBrands.has(p.item.b)), 1)[0]
  const catalog = withFit([...main, ...(explore ? [explore] : [])])
    .map((r) => ({
      ...r,
      reason: r.explore ? `小众探索位：${reasonFor(profile, r.item, pos)}` : reasonFor(profile, r.item, pos),
    }))

  return { owned, catalog, pos, profile }
}

export function similarPerfumes(item, n = 6) {
  const base = vecOf(item)
  const list = []
  for (const other of ITEMS) {
    if (other.k === item.k) continue
    const { v, norm } = vecOf(other)
    const cos = cosine(v, norm, base.v, base.norm)
    list.push({ item: other, score: 0.8 * cos + 0.2 * (bayesRating(other) / 10) + 0.03 * (Math.log1p(other.rc || 0) / POP_DEN) })
  }
  list.sort((a, b) => b.score - a.score)
  const picked = selectDiverse(list.slice(0, 200), n)
  return picked.map((p) => p.item)
}

// ---------------------------------------------------------------- 香水库分析
function archetypeOf(en) {
  if (['woody', 'smoky', 'chypre'].includes(en)) return '沉静木质派'
  if (['citrus', 'green', 'watery', 'aromatic'].includes(en)) return '清透自然派'
  if (['floral', 'rose', 'jasmine', 'powdery'].includes(en)) return '花香浪漫派'
  if (['amber', 'vanilla', 'warm spicy', 'gourmand', 'oud', 'leather', 'tobacco', 'fruity'].includes(en)) return '浓郁东方派'
  return '气味探索者'
}

// 「适合再试」（REC-03）：0.7 × 相似延续 + 0.3 × 互补/新鲜度，再做香调多样性 rerank
// （同品牌最多 1 支、同主香调最多 2 支）；喜欢过的香作为弱正反馈并入画像（REC-05），不喜欢做负向惩罚。
export function buildInsights(ownedKeys, dislikedKeys = [], likedKeys = []) {
  const ownedItems = ownedKeys.map((k) => BY_KEY.get(k)).filter(Boolean)
  const empty = { total: 0, archetype: '', summary: '', topAccords: [], gaps: [], next: [] }
  if (!ownedItems.length) return empty
  const prefs = buildPrefs({ ownedKeys, dislikedKeys, likedKeys })
  const { ownedSet, dislikedSet } = prefs
  const cnt = {}
  for (const it of ownedItems) {
    const seen = new Set()
    for (const a of (it.ae || []).slice(0, 3)) {
      if (seen.has(a)) continue
      seen.add(a)
      cnt[a] = (cnt[a] || 0) + 1
    }
  }
  const sorted = Object.entries(cnt).sort((a, b) => b[1] - a[1])
  const maxV = sorted.length ? sorted[0][1] : 1
  const topAccords = sorted.slice(0, 4).map(([en, value]) => ({
    en, zh: ACCORD_ZH[en] || en, value, percent: Math.round((value / maxV) * 100),
  }))
  const n = ownedItems.length
  const names = topAccords.slice(0, 2).map((a) => a.zh).join('与')
  const summary = `你的香水库共 ${n} 瓶，以${names || '多元香调'}为核心。`
  const archetype = archetypeOf(topAccords[0]?.en || '')

  const sum = (arr) => arr.reduce((s, a) => s + (cnt[a] || 0), 0)
  const gaps = []
  const fresh = sum(['citrus', 'watery', 'green', 'aromatic'])
  if (fresh <= n * 0.25) gaps.push('清透夏日位偏少：可以补一瓶柑橘、绿叶或水生调的香水，夏天和运动场景会更从容。')
  const rich = sum(['amber', 'woody', 'oud', 'leather', 'smoky', 'tobacco', 'warm spicy', 'gourmand'])
  if (n >= 3 && rich >= n * 0.8) gaps.push('你的收藏整体偏秋冬与浓郁，日常通勤可以加一支轻盈的柑橘或麝香调平衡。')
  const floral = sum(['floral', 'rose', 'jasmine', 'powdery'])
  if (floral === 0) gaps.push('花香位是空白：约会或正式场合可以补一支玫瑰、白花或粉感花香。')
  if (!gaps.length) gaps.push('香调覆盖面不错，可以围绕你最常穿的风格继续扩展。')

  // 画像 = 已拥有 + 0.5 × 喜欢
  const agg = new Float32Array(ACCORD_LIST.length)
  for (const c of prefs.own.vecs) for (let j = 0; j < agg.length; j++) agg[j] += c.v[j]
  for (const c of prefs.like.vecs) for (let j = 0; j < agg.length; j++) agg[j] += 0.5 * c.v[j]
  let an2 = 0
  for (let j = 0; j < agg.length; j++) an2 += agg[j] * agg[j]
  const an = Math.sqrt(an2) + 1e-6
  const coverage = new Set(ownedItems.flatMap((it) => (it.ae || []).slice(0, 3)))

  const list = []
  for (let i = 0; i < ITEMS.length; i++) {
    const item = ITEMS[i]
    if (ownedSet.has(item.k) || dislikedSet.has(item.k)) continue
    const { v, norm } = vecOf(item)
    const sim = cosine(v, norm, agg, an)
    const top = (item.ae || []).slice(0, 3)
    const novelty = top.length ? top.filter((a) => !coverage.has(a)).length / top.length : 0
    // 互补项：有新香调，但又不能与画像完全无关（避免「为了新而新」）
    const complement = novelty * Math.min(1, sim / 0.35)
    const blend = 0.7 * sim + 0.3 * complement
    const score = 0.72 * blend + qualityScore(item) - DISLIKE_PENALTY * dislikeSimilarity(item, prefs)
    list.push({ item, score, fit: sim, novelty })
  }
  list.sort((a, b) => b.score - a.score)
  const picked = withFit(selectDiverse(list.slice(0, 600), 4, { maxPerAccord: 2 }))
  const ownedAcc = ownedItems.map((it) => ({ it, acc: new Set((it.ae || []).slice(0, 3)) }))
  const next = picked.map((r) => {
    const mine = (r.item.ae || []).slice(0, 3)
    const fresh = mine.filter((a) => !coverage.has(a)).map((a) => ACCORD_ZH[a] || a)
    let reason = '与你香水库的整体香调结构接近，是自然的延伸。'
    for (const o of ownedAcc) {
      const shared = mine.filter((a) => o.acc.has(a))
      if (shared.length) {
        const zh = shared.slice(0, 2).map((a) => ACCORD_ZH[a] || a).join('、')
        reason = fresh.length
          ? `延续「${o.it.n}」的${zh}，又补上你香水库里少见的${fresh.slice(0, 2).join('、')}。`
          : `和你香水库里的「${o.it.n}」共享${zh}香调，气质一脉相承。`
        break
      }
    }
    return { ...r, reason }
  })
  return { total: n, archetype, summary, topAccords, gaps: gaps.slice(0, 2), next }
}

// ---------------------------------------------------------------- 画像构造
export function defaultManualProfile() {
  return {
    style: { primary: '极简通勤', secondary: [] },
    colors: { palette: '黑白灰', tone: '中性' },
    season: '四季皆宜',
    occasions: ['通勤'],
    formality: 3,
    materials: [],
    mood_keywords: [],
    outfit_summary: '',
    source: 'manual',
  }
}

export function normalizeVisionProfile(raw) {
  if (!raw || typeof raw !== 'object') return null
  if (raw.valid === false) return { valid: false, reason: String(raw.reason || '画面中没有可辨认的穿搭') }
  const order = (arr, list, max) => {
    const out = []
    if (!Array.isArray(arr)) return out
    for (const x of arr) {
      const s = String(x || '').trim()
      if (list.includes(s) && !out.includes(s)) out.push(s)
      if (out.length >= max) break
    }
    return out
  }
  const styleIn = raw.style && typeof raw.style === 'object' ? raw.style : {}
  let primary = String(styleIn.primary || '').trim()
  if (!STYLES.includes(primary)) primary = '极简通勤'
  const secondary = order(styleIn.secondary, STYLES, 2).filter((s) => s !== primary)
  const colorsIn = raw.colors && typeof raw.colors === 'object' ? raw.colors : {}
  let palette = String(colorsIn.palette || '').trim()
  if (!PALETTES.includes(palette)) palette = '黑白灰'
  let tone = String(colorsIn.tone || '').trim()
  if (!TONES.includes(tone)) tone = '中性'
  let season = String(raw.season || '').trim()
  if (!SEASONS.includes(season)) season = '四季皆宜'
  let formality = Math.round(Number(raw.formality) || 3)
  formality = Math.min(5, Math.max(1, formality))
  const occasions = order(raw.occasions, OCCASIONS, 3)
  return {
    source: 'vision',
    confidence: Math.max(0, Math.min(1, Number(raw.confidence) || 0)),
    outfit_summary: String(raw.outfit_summary || '今日穿搭').slice(0, 90),
    season,
    temperature_feel: String(raw.temperature_feel || '适中'),
    formality,
    formality_label: String(raw.formality_label || ''),
    style: { primary, secondary },
    colors: { palette, tone, items: Array.isArray(colorsIn.items) ? colorsIn.items.slice(0, 4) : [] },
    materials: order(raw.materials, MATERIALS, 4),
    occasions: occasions.length ? occasions : ['休闲'],
    mood_keywords: order(raw.mood_keywords, MOODS, 4),
    uncertain_fields: Array.isArray(raw.uncertain_fields) ? raw.uncertain_fields.slice(0, 6) : [],
  }
}