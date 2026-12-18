// 统一图片兜底：图片缺失或加载失败时显示品牌色首字占位，不出现破图（对应 H5 版 SafeImage.vue）
// 属性：src、text（占位首字母来源）、sub（占位小字，可选）、mode（默认 aspectFill）、radius（圆角，rpx 数字）
function firstChar(s) {
  const str = String(s || '').trim()
  if (!str) return '香'
  return Array.from(str)[0]
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    src: { type: String, value: '' },
    text: { type: String, value: '' },
    sub: { type: String, value: '' },
    mode: { type: String, value: 'aspectFill' },
    radius: { type: Number, value: 0 },
  },
  data: {
    broken: false,
    letter: '香',
    showImage: false,
    boxStyle: '',
  },
  observers: {
    src(src) {
      // 换图后重新尝试加载
      this.setData({ broken: false, showImage: !!src })
    },
    text(text) {
      this.setData({ letter: firstChar(text) })
    },
    radius(r) {
      this.setData({ boxStyle: r > 0 ? `border-radius:${r}rpx;` : '' })
    },
  },
  lifetimes: {
    attached() {
      this.setData({
        letter: firstChar(this.data.text),
        showImage: !!this.data.src && !this.data.broken,
        boxStyle: this.data.radius > 0 ? `border-radius:${this.data.radius}rpx;` : '',
      })
    },
  },
  methods: {
    onError() {
      if (this.data.broken) return
      this.setData({ broken: true, showImage: false })
    },
  },
})
