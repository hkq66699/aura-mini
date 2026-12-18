const cloud = require('./lib/cloud')
const store = require('./lib/store')

App({
  onLaunch() {
    cloud.init()
    store.init()
    // 启动时从云端拉一次状态（未配置云开发时直接跳过）；失败不影响使用，本机数据照常可用
    store.pull().catch(() => {})
  },
  onShow() {
    store.flush()
  },
})
