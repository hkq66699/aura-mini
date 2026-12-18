// 香水卡片（香库网格 / 相似推荐等）。点按只抛出 tap 事件 { key }，由页面负责跳转。
// 属性：item（util.cardOf 结构）、owned（可选：显示「已拥有」角标）
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    item: { type: Object, value: null },
    owned: { type: Boolean, value: false },
  },
  data: {
    key: '',
    name: '',
    brand: '',
    img: '',
    sub: 'AURA',
    rating: '',
    accordsText: '',
    label: '',
  },
  observers: {
    item(item) {
      this.setData(this._view(item))
    },
  },
  lifetimes: {
    attached() {
      this.setData(this._view(this.data.item))
    },
  },
  methods: {
    _view(item) {
      const it = item || {}
      const accords = Array.isArray(it.a) ? it.a : []
      return {
        key: it.k || '',
        name: it.n || '',
        brand: it.b || '',
        img: it.img || '',
        sub: accords[0] || 'AURA',
        rating: it.r ? String(it.r) : '',
        accordsText: accords.slice(0, 2).join(' · '),
        label: [it.b, it.n].filter(Boolean).join(' '),
      }
    },
    onTap() {
      if (!this.data.key) return
      this.triggerEvent('tap', { key: this.data.key })
    },
  },
})
