<template>
  <img v-if="src && !broken" :src="src" :alt="alt" :loading="loading" decoding="async" @error="broken = true" />
  <div v-else class="safe-fallback" :aria-label="alt"><span>{{ letter }}</span><small v-if="sub">{{ sub }}</small></div>
</template>

<script setup>
// 统一图片兜底（STB-06）：图片缺失或加载失败时显示品牌色首字占位，不出现破图
import { computed, ref, watch } from 'vue'

const props = defineProps({
  src: { type: String, default: '' },
  alt: { type: String, default: '' },
  text: { type: String, default: '' },
  sub: { type: String, default: '' },
  loading: { type: String, default: 'lazy' },
})
const broken = ref(false)
watch(() => props.src, () => { broken.value = false })
const letter = computed(() => (props.text || props.alt || '香').slice(0, 1))
</script>

<style scoped>
.safe-fallback {
  width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
  background: linear-gradient(140deg, #d9cbb8, #8f7a5e); color: #fff; font-family: var(--serif);
}
.safe-fallback span { font-size: 1.9em; line-height: 1; }
.safe-fallback small { font-family: var(--sans); font-size: 11px; letter-spacing: .1em; opacity: .9; }
</style>
