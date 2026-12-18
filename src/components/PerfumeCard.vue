<template>
  <router-link :to="`/perfume/${item.k}`" class="pcard">
    <div class="pmedia">
      <SafeImage :src="imgUrl(item)" :alt="item.n" :text="item.n" :sub="item.a?.[0] || 'AURA'" />
      <span v-if="item.r" class="prating"><i>★</i> {{ item.r }}</span>
      <span v-if="owned" class="powned"><AppIcon name="check" /> 已拥有</span>
    </div>
    <div class="pbody">
      <div class="pbrand">{{ item.b }}</div>
      <div class="pname">{{ item.n }}</div>
      <div class="paccords">{{ (item.a || []).slice(0, 2).join(' · ') }}</div>
    </div>
  </router-link>
</template>
<script setup>
import { imgUrl } from '@/data/index.js'
import AppIcon from './AppIcon.vue'
import SafeImage from './SafeImage.vue'

defineProps({
  item: { type: Object, required: true },
  owned: { type: Boolean, default: false },
})
</script>
<style scoped>
.pcard {
  display: flex; flex-direction: column; background: var(--paper);
  border: 1px solid var(--line); border-radius: 16px; overflow: hidden;
  box-shadow: 0 6px 18px rgba(33, 48, 38, .04); transition: transform .15s;
}
.pcard:active { transform: scale(.98); }
.pmedia { position: relative; aspect-ratio: 1 / 1.06; background: #f2eee5; overflow: hidden; font-size: 18px; }
.pmedia img { width: 100%; height: 100%; object-fit: cover; }
.prating {
  position: absolute; top: 8px; right: 8px; display: inline-flex; align-items: center; gap: 2px;
  background: rgba(255, 254, 251, .94); color: var(--ink); font-size: 12px; font-weight: 600;
  padding: 3px 8px; border-radius: 999px; backdrop-filter: blur(4px);
}
.prating i { font-style: normal; color: #a87a20; }
.powned {
  position: absolute; left: 8px; top: 8px; display: inline-flex; align-items: center; gap: 2px;
  background: rgba(41, 75, 56, .9); color: #fff; font-size: 11px; padding: 3px 8px; border-radius: 999px;
}
.powned svg { width: 11px; height: 11px; }
.pbody { padding: 9px 10px 11px; }
.pbrand { font-size: 12px; color: var(--muted); letter-spacing: .02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pname {
  font-family: var(--serif); font-size: 15px; line-height: 1.35; color: var(--ink); margin: 2px 0 4px;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 40px;
}
.paccords { font-size: 12px; color: var(--forest); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
