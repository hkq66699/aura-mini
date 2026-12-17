<template>
  <article class="match">
    <router-link :to="`/perfume/${item.k}`" class="mmedia">
      <img v-if="item.img && !broken" :src="imgUrl(item)" :alt="item.n" loading="lazy" @error="broken = true" />
      <div v-else class="mfallback">{{ (item.n || '香').slice(0, 1) }}</div>
      <span v-if="match" class="mbadge"><b>{{ match }}%</b><i>契合</i></span>
    </router-link>
    <div class="mbody">
      <div class="mtop">
        <div class="mbrand">{{ item.b }}<template v-if="item.g"> · {{ genderZh(item.g) }}</template></div>
        <span v-if="item.r" class="mrating">★ {{ item.r }}</span>
      </div>
      <router-link :to="`/perfume/${item.k}`" class="mname">{{ item.n }}</router-link>
      <div class="maccords">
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
import { ref, watch } from 'vue'
import { imgUrl, genderZh } from '@/data/index.js'
import AppIcon from './AppIcon.vue'

const props = defineProps({
  item: { type: Object, required: true },
  match: { type: Number, default: 0 },
  reason: { type: String, default: '' },
  owned: { type: Boolean, default: false },
  showAdd: { type: Boolean, default: false },
})
defineEmits(['add'])
const broken = ref(false)
watch(() => props.item?.k, () => { broken.value = false })
</script>
<style scoped>
.match {
  display: flex; gap: 12px; padding: 12px; background: var(--paper);
  border: 1px solid var(--line); border-radius: 18px; box-shadow: 0 6px 18px rgba(33, 48, 38, .04);
}
.mmedia {
  position: relative; flex: 0 0 92px; height: 116px; border-radius: 13px; overflow: hidden;
  background: #f2eee5; align-self: flex-start;
}
.mmedia img { width: 100%; height: 100%; object-fit: cover; }
.mfallback { width: 100%; height: 100%; display: grid; place-items: center; font-family: var(--serif); font-size: 32px; color: #fff; background: linear-gradient(140deg, #d9cbb8, #8f7a5e); }
.mbadge {
  position: absolute; left: 6px; bottom: 6px; display: inline-flex; align-items: baseline; gap: 2px;
  background: var(--forest); color: #fff; padding: 3px 7px; border-radius: 999px;
}
.mbadge b { font-family: var(--serif); font-size: 12px; font-weight: 500; }
.mbadge i { font-style: normal; font-size: 8px; opacity: .85; }
.mbody { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mtop { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.mbrand { font-size: 10px; color: var(--muted); letter-spacing: .04em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mrating { font-size: 10px; color: #9a7736; white-space: nowrap; }
.mname {
  font-family: var(--serif); font-size: 18px; line-height: 1.3; margin: 3px 0 6px; color: var(--ink);
  display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;
}
.maccords { display: flex; flex-wrap: wrap; gap: 4px; }
.maccords span { font-size: 9px; color: var(--forest); background: var(--forest-soft); padding: 2px 6px; border-radius: 999px; }
.mreason {
  margin: 8px 0 8px; padding-left: 8px; border-left: 2px solid var(--gold);
  font-size: 11px; line-height: 1.65; color: var(--soft-text);
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
}
.mfoot { margin-top: auto; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 8px; border-top: 1px dashed var(--line); }
.mlink { display: inline-flex; align-items: center; gap: 3px; font-size: 11px; color: var(--forest); }
.mlink svg { width: 11px; height: 11px; }
.madd {
  border: 1px solid var(--forest); background: transparent; color: var(--forest);
  font-size: 10px; padding: 4px 9px; border-radius: 999px; cursor: pointer;
}
.madd:active { background: var(--forest); color: #fff; }
.mowned { display: inline-flex; align-items: center; gap: 3px; font-size: 10px; color: var(--muted); }
.mowned svg { width: 11px; height: 11px; }
</style>