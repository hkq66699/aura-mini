// 小程序 lib/engine.js 的打包入口：H5 版配香引擎 + 香料图谱 + 数据索引，原样复用。
export * from '../../src/lib/engine.js'
export { notesOf, signatureNotes, sharedNotes, noteNeighbors, perfumesWithNote, noteStats } from '../../src/lib/notes.js'
export { DATA, ITEMS, BY_KEY, INDEX_OF, genderZh } from './mp-data.js'
