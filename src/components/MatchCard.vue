<template>
  <article class="match">
    <router-link :to="`/perfume/${item.k}`" class="mmedia" :aria-label="`查看 ${item.n}`">
      <SafeImage :src="imgUrl(item)" :alt="item.n" :text="item.n" />
      <span v-if="fit" class="mbadge" :class="fit.level">{{ fit.label }}</span>
    </router-link>
    <div class="mbody">
      <div class="mtop">
        <div class="mbrand">{{ item.b }}<template v-if="item.g"> · {{ genderZh(item.g) }}</template></div>
        <span v-if="item.r" class="mrating">★ {{ item.r }}</span>
      </div>
      <router-link :to="`/perfume/${item.k}`" class="mname"><span>{{ item.n }}</span></router-link>
      <div class="maccords">
        <span v-if="explore" class="explore">小众探索</span>
        <span v-if="taste" class="taste">合你口味</span>
        <span v-for="a in (item.a || []).slice(0, 3)" :key="a">{{ a }}</span>
      </div>
      <p v-if="reason" class="mreason">{{ reason }}</p>
      <div class="mfoot">
        <router-link :to="`/perfume/${item.k}`" class="mlink">查看详情 <AppIcon name="arrow" /></router-link>
        <button v-if="showAdd && !owned" class="madd" @click="$emit('add', item)">＋ 放入香水库</button>
        <span v-else-if="owned" class="mowned"><AppIcon name="check" /> 已在香水库</span>
      </div>
    </div>
  </article>
</template>
<script setup>
import { imgUrl, genderZh } from '@/data/index.js'
import AppIcon from './AppIcon.vue'
import SafeImage from './SafeImage.vue'

defineProps({
  item: { type: Object, required: true },
  fit: { type: Object, default: null },
  reason: { type: String, default: '' },
  explore: { type: Boolean, default: false },
  taste: { type: Boolean, default: false },
  owned: { type: Boolean, default: false },
  showAdd: { type: Boolean, default: false },
})
defineEmits(['add'])
</script>
<style scoped>
.match {
  display: flex; gap: 12px; padding: 12px; background: var(--paper);
  border: 1px solid var(--line); border-radius: 18px; box-shadow: 0 6px 18px rgba(33, 48, 38, .04);
}
.mmedia {
  position: relative; flex: 0 0 92px; height: 120px; border-radius: 13px; overflow: hidden;
  background: #f2eee5; align-self: flex-start; font-size: 18px;
}
.mmedia img { width: 100%; height: 100%; object-fit: cover; }
.mbadge {
  position: absolute; left: 6px; bottom: 6px; display: inline-flex; align-items: center;
  background: var(--forest); color: #fff; padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 600;
}
.mbadge.mid { background: #5d6f52; }
.mbadge.low { background: rgba(60, 62, 58, .82); }
.mbody { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mtop { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.mbrand { font-size: 12px; color: var(--muted); letter-spacing: .02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mrating { font-size: 12px; color: var(--gold-text); white-space: nowrap; }
.mname {
  /* 视觉上是一行标题，点击热区补足到 44px（上下负外边距抵消多出的高度） */
  display: flex; align-items: center; min-height: 44px; margin: -8px 0 -4px;
  font-family: var(--serif); font-size: 18px; line-height: 1.3; color: var(--ink);
}
.mname span { display: block; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.maccords { display: flex; flex-wrap: wrap; gap: 4px; }
.maccords span { font-size: 11px; color: var(--forest); background: var(--forest-soft); padding: 2px 7px; border-radius: 999px; }
.maccords span.explore { background: var(--gold-soft); color: var(--gold-text); }
.maccords span.taste { background: var(--forest); color: #fff; }
.mreason {
  margin: 8px 0 6px; padding-left: 8px; border-left: 2px solid var(--gold);
  font-size: 12px; line-height: 1.65; color: var(--soft-text);
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
}
.mfoot { margin-top: auto; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 2px; border-top: 1px dashed var(--line); }
.mlink { display: inline-flex; align-items: center; gap: 3px; font-size: 13px; color: var(--forest); min-height: 44px; }
.mlink svg { width: 12px; height: 12px; }
.madd {
  position: relative; border: 1px solid var(--forest); background: transparent; color: var(--forest);
  font-size: 12px; min-height: 34px; padding: 0 11px; border-radius: 999px; cursor: pointer;
}
.madd:after { content: ''; position: absolute; inset: -5px 0; }
.madd:active { background: var(--forest); color: #fff; }
.mowned { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; color: var(--muted); }
.mowned svg { width: 12px; height: 12px; }
</style>
