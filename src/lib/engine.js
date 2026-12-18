// AURA 配香引擎（小程序纯前端版）：把主项目 stylist_api.py 的打分逻辑完整搬到浏览器。
// 数据：1000 支热门香水（来自 37,805 条中文香库），全部带压缩后的真实瓶身图。
import { DATA, ITEMS, BY_KEY, INDEX_OF } from '../data/index.js'
import { noteVecOf, noteCosine, aggregateNotes, sharedNotes, signatureNotes } from './notes.js'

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

// ---------------------------------------------------------------- 相似度：香调 + 香料两层
// 香调（21 类）决定大方向，香料（392 种，见 notes.js）决定细节：
// 同样标「木质」的雪松香和沉香香，在香调层一样，在香料层就能分开。
export const NOTE_SHARE = 0.6

function cosine(a, an, b, bn) {
  let dot = 0
  for (let j = 0; j < a.length; j++) if (a[j] && b[j]) dot += a[j] * b[j]
  return dot / (an * bn)
}

export function accordSimilarity(a, b) {
  const x = vecOf(a), y = vecOf(b)
  return cosine(x.v, x.norm, y.v, y.norm)
}

export function perfumeSimilarity(a, b) {
  return (1 - NOTE_SHARE) * accordSimilarity(a, b) + NOTE_SHARE * noteCosine(noteVecOf(a), noteVecOf(b))
}

// ---------------------------------------------------------------- 口味画像（REC-02 / REC-05）
// 不喜欢 → 负向惩罚；已拥有、喜欢 → 正反馈（喜欢按 0.5 支折算）。
// 口味的话语权随信号数量增长：只有 1 支时几乎不影响结果，攒到 3–5 支后开始明显左右排序，
// 上限 TASTE_MAX —— 穿搭 / 场合定方向，口味在方向内挑人。
export const DISLIKE_PENALTY = 0.3
export const TASTE_MAX = 0.3
const TASTE_HALF = 3
const LIKED_WEIGHT = 0.5

export function tasteStrength(signals) {
  return TASTE_MAX * (signals / (signals + TASTE_HALF))
}

function aggregate(entries) {
  const agg = new Float32Array(ACCORD_LIST.length)
  const items = []
  let signals = 0
  for (const { item, weight = 1 } of entries) {
    if (!item) continue
    const c = vecOf(item)
    items.push(item)
    signals += weight
    for (let j = 0; j < agg.length; j++) agg[j] += (weight * c.v[j]) / c.norm
  }
  let n2 = 0
  for (let j = 0; j < agg.length; j++) n2 += agg[j] * agg[j]
  return { v: agg, norm: Math.sqrt(n2) + 1e-6, items, count: items.length, signals, notes: aggregateNotes(entries.filter((e) => e.item)) }
}

function simToAggregate(item, agg) {
  const { v, norm } = vecOf(item)
  return (1 - NOTE_SHARE) * cosine(v, norm, agg.v, agg.norm) + NOTE_SHARE * noteCosine(noteVecOf(item), agg.notes)
}

export function buildPrefs({ ownedKeys = [], dislikedKeys = [], likedKeys = [] } = {}) {
  const disliked = new Set(dislikedKeys)
  const owned = new Set(ownedKeys)
  const own = ownedKeys.filter((k) => !disliked.has(k)).map((k) => ({ item: BY_KEY.get(k), weight: 1 }))
  const like = likedKeys.filter((k) => !disliked.has(k) && !owned.has(k)).map((k) => ({ item: BY_KEY.get(k), weight: LIKED_WEIGHT }))
  return {
    ownedSet: owned,
    dislikedSet: disliked,
    neg: aggregate(dislikedKeys.map((k) => ({ item: BY_KEY.get(k), weight: 1 }))),
    taste: aggregate([...own, ...like]),
  }
}

// 与「不喜欢」的相似度 = 0.4 ×「像不像被点掉的某一支」（香调 + 香料，精确到具体味道）
//                      + 0.6 ×「属不属于被反复点掉的那一类」（只看香调大类）。
// 前者让惩罚精确：点掉一支沉香木质，雪松木质受的牵连小；
// 后者保证「连续点掉几支花香 → 花香整体下沉」这个用户能感知的规律仍然成立。
export function dislikeSimilarity(item, prefs) {
  if (!prefs?.neg?.count) return 0
  let maxSim = 0
  for (const d of prefs.neg.items) maxSim = Math.max(maxSim, perfumeSimilarity(item, d))
  const { v, norm } = vecOf(item)
  return 0.4 * maxSim + 0.6 * cosine(v, norm, prefs.neg.v, prefs.neg.norm)
}

export function tasteSimilarity(item, prefs) {
  if (!prefs?.taste?.count) return 0
  return simToAggregate(item, prefs.taste)
}

// 全库每支香相对口味的贴近程度（0–1）：两层相似度的绝对值偏小且因人而异，
// 所以按「全库里最像你口味的那支 = 1」归一，口味项才有稳定、可解释的话语权。
function tasteRelevance(prefs) {
  if (!prefs?.taste?.count) return null
  const rel = new Float64Array(ITEMS.length)
  let max = 1e-6
  for (let i = 0; i < ITEMS.length; i++) {
    rel[i] = tasteSimilarity(ITEMS[i], prefs)
    if (rel[i] > max) max = rel[i]
  }
  for (let i = 0; i < rel.length; i++) rel[i] /= max
  return rel
}

// 口味锚点：库里 / 喜欢里与这支最像的一支，以及两者共有的香料（用于推荐理由）
export function tasteAnchor(item, prefs, minSim = 0.45) {
  if (!prefs?.taste?.count) return null
  let best = null
  for (const o of prefs.taste.items) {
    if (o.k === item.k) continue
    const sim = perfumeSimilarity(item, o)
    if (!best || sim > best.sim) best = { item: o, sim }
  }
  if (!best || best.sim < minSim) return null
  const shared = sharedNotes(item, best.item, 2)
  return shared.length ? { ...best, shared } : null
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
  const taste = tasteRelevance(prefs)
  const tasteW = taste ? tasteStrength(prefs.taste.signals) : 0
  const hasNeg = !!prefs?.neg?.count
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
    // 综合分 = 穿搭契合 + 质量 − 场合禁忌 + 口味 − 不喜欢
    scores[i] = 0.66 * acc + qualityScore(item) - pen
      + (taste ? tasteW * taste[i] : 0)
      - (hasNeg ? DISLIKE_PENALTY * dislikeSimilarity(item, prefs) : 0)
  }
  return { scores, fits, taste, pos, neg }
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
// 契合度只回答一个问题：这支香和「今天这套穿搭 / 场合」的方向有多一致（香调层的绝对余弦相似度），
// 不掺评分、热度和个人口味 —— 口味另用「合你口味」标记表达，两件事分开说。
// 阈值取自 scripts/calibrate_fit.mjs：2,000 组随机标签 + 4 组速配下「每组第 3 名」的 p67 / p25，
// 即大约 1/3 的结果算高契合；画像越模糊（标签互相打架）越难拿到高契合，这是如实反映。
export const FIT_LEVELS = [
  { min: 0.82, level: 'high', label: '高契合' },
  { min: 0.75, level: 'mid', label: '较契合' },
  { min: -1, level: 'low', label: '可以一试' },
]

export function fitOf(acc) {
  const lv = FIT_LEVELS.find((l) => acc >= l.min) || FIT_LEVELS[FIT_LEVELS.length - 1]
  return { level: lv.level, label: lv.label }
}

function withFit(picked) {
  return picked.map((p) => ({ item: p.item, score: p.score, fit: fitOf(p.fit ?? 0), explore: !!p.explore, taste: !!p.taste }))
}

// 推荐理由三段式：① 穿搭为什么指向它（香调）② 它具体是什么味道（代表香料）③ 和你的口味有什么关系（与库里某支共有的香料）
export function reasonFor(profile, item, pos, prefs = null) {
  const hit = (item.ae || []).map((a, idx) => ({ a, s: (pos[a] || 0) * (1.15 - 0.1 * idx) }))
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s)
  const zh = hit.slice(0, 2).map((x) => ACCORD_ZH[x.a] || x.a).join('、')
  const style = profile.style?.primary || '这套'
  const palette = profile.colors?.palette || ''
  const sig = signatureNotes(item, 2)
  const anchor = tasteAnchor(item, prefs)
  let text
  if (zh) {
    const cue = `${style}${palette ? ' · ' + palette : ''}`
    text = `${cue} → 命中${zh}香调`
  } else {
    const kws = profile.mood_keywords || []
    text = `整体气息与${kws.length ? `“${kws.slice(0, 2).join('、')}”的气质` : `“${style}”的风格`}不冲突`
  }
  if (sig.length) text += `，主打${sig.join('、')}`
  text += '。'
  if (anchor) text += `和你${prefs.ownedSet.has(anchor.item.k) ? '库里' : '喜欢'}的「${anchor.item.n}」同有${anchor.shared.join('、')}。`
  else {
    const occ = (profile.occasions || []).slice(0, 2).join('、')
    if (zh && occ) text += `也贴${occ}的场合。`
  }
  return text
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
  const catalog = withFit([...main, ...(explore ? [explore] : [])].map((p) => ({ ...p, taste: !!tasteAnchor(p.item, prefs, 0.5) })))
    .map((r) => ({
      ...r,
      reason: r.explore ? `小众探索位：${reasonFor(profile, r.item, pos, prefs)}` : reasonFor(profile, r.item, pos, prefs),
    }))

  return { owned, catalog, pos, profile }
}

export function similarPerfumes(item, n = 6) {
  const list = []
  for (const other of ITEMS) {
    if (other.k === item.k) continue
    const sim = perfumeSimilarity(item, other)
    list.push({ item: other, score: 0.8 * sim + 0.2 * (bayesRating(other) / 10) + 0.03 * (Math.log1p(other.rc || 0) / POP_DEN) })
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

  // 画像 = 已拥有 + 0.5 × 喜欢（香调 + 香料两层，见 buildPrefs）
  const coverage = new Set(ownedItems.flatMap((it) => (it.ae || []).slice(0, 3)))

  const list = []
  const cands = []
  for (let i = 0; i < ITEMS.length; i++) {
    const item = ITEMS[i]
    if (ownedSet.has(item.k) || dislikedSet.has(item.k)) continue
    cands.push({ item, sim: tasteSimilarity(item, prefs) })
  }
  // 两层相似度的绝对值比单看香调小，先按候选里的最高值归一，再与互补项混合
  const simMax = cands.reduce((m, c) => Math.max(m, c.sim), 1e-6)
  for (const { item, sim } of cands) {
    const rel = sim / simMax
    const top = (item.ae || []).slice(0, 3)
    const novelty = top.length ? top.filter((a) => !coverage.has(a)).length / top.length : 0
    // 互补项：有新香调，但又不能与画像完全无关（避免「为了新而新」）
    const complement = novelty * Math.min(1, rel / 0.6)
    const blend = 0.7 * rel + 0.3 * complement
    const score = 0.72 * blend + qualityScore(item) - DISLIKE_PENALTY * dislikeSimilarity(item, prefs)
    list.push({ item, score, fit: rel, novelty })
  }
  list.sort((a, b) => b.score - a.score)
  const picked = withFit(selectDiverse(list.slice(0, 600), 4, { maxPerAccord: 2 }))
  const next = picked.map((r) => {
    const fresh = (r.item.ae || []).slice(0, 3).filter((a) => !coverage.has(a)).map((a) => ACCORD_ZH[a] || a)
    const anchor = tasteAnchor(r.item, prefs, 0.3)
    let reason = '与你香水库的整体香调结构接近，是自然的延伸。'
    if (anchor) {
      const where = ownedSet.has(anchor.item.k) ? '' : '你喜欢的'
      reason = fresh.length
        ? `延续${where}「${anchor.item.n}」的${anchor.shared.join('、')}，又补上你香水库里少见的${fresh.slice(0, 2).join('、')}香调。`
        : `和${where}「${anchor.item.n}」同有${anchor.shared.join('、')}，气质一脉相承。`
    } else if (fresh.length) {
      reason = `大方向和你的香水库接近，又带来少见的${fresh.slice(0, 2).join('、')}香调，主打${signatureNotes(r.item, 2).join('、')}。`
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