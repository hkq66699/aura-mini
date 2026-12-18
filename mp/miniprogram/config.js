// 小程序运行配置。上线前需要填写的只有 CLOUD_ENV 和 IMAGE_BASE，见 mp/README.md「上线步骤」。
module.exports = {
  // 对外版本号（「我的 → 关于」展示）
  APP_VERSION: '261218V1.0',
  // 微信云开发环境 ID（云开发控制台 → 设置 → 环境 ID）。留空 = 纯本机模式：
  // 香水库 / 不喜欢 / 喜欢只存在本机，评论区显示「评论功能即将开放」，其余功能完整可用。
  CLOUD_ENV: '',
  // 瓶身图根地址：把 public/images/*.webp 上传到云存储 images/ 目录后，填「cloud://环境ID.存储桶ID/images/」。
  // 留空时显示品牌首字母占位图。
  IMAGE_BASE: '',
  FEATURES: {
    // 评论区（用户发布内容 / UGC）开关，默认关闭：个人主体小程序通常不能开放用户评论，提交审核会被驳回。
    // 小程序主体是企业 / 个体工商户、且已在后台补充「社交 - 笔记 / 评论」等类目后，再改成 true。
    comments: false,
  },
}
