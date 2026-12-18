// 配香结果卡片（对应 H5 版 MatchCard.vue）：契合度角标、小众探索 / 合你口味标签、香调、推荐理由、
// 查看详情、＋ 放入香水库 / 已在香水库。组件内部不跳转、不改状态，只抛事件：
//   open → { key }（点图片 / 名称 / 查看详情）；add → { key }（点「＋ 放入香水库」）
const FIT_LEVELS = ['high', 'mid', 'low']

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    item: { type: Object, value: null },
    fit: { type: Object, value: null },
    reason: { type: String, value: '' },
    explore: { type: Boolean, value: false },
    taste: { type: Boolean, value: false },
    owned: { type: Boolean, value: false },
    showAdd: { type: Boolean, value: false },
  },
  data: {
    key: '',
    name: '',
    img: '',
    brandLine: '',
    rating: '',
    accords: [],
    fitLabel: '',
    fitClass: '',
  },
  observers: {
    item(item) {
      this.setData(this._itemView(item))
    },
    fit(fit) {
      this.setData(this._fitView(fit))
    },
  },
  lifetimes: {
    attached() {
      this.setData(Object.assign(this._itemView(this.data.item), this._fitView(this.data.fit)))
    },
  },
  methods: {
    _itemView(item) {
      const it = item || {}
      const gz = it.gz || ''
      return {
        key: it.k || '',
        name: it.n || '',
        img: it.img || '',
        brandLine: (it.b || '') + (gz ? ' · ' + gz : ''),
        rating: it.r ? String(it.r) : '',
        accords: (Array.isArray(it.a) ? it.a : []).slice(0, 3),
      }
    },
    _fitView(fit) {
      const level = fit && FIT_LEVELS.indexOf(fit.level) >= 0 ? fit.level : 'high'
      return { fitLabel: (fit && fit.label) || '', fitClass: 'mbadge-' + level }
    },
    onOpen() {
      if (!this.data.key) return
      this.triggerEvent('open', { key: this.data.key })
    },
    onAdd() {
      if (!this.data.key || this.data.owned) return
      this.triggerEvent('add', { key: this.data.key })
    },
  },
})
