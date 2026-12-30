const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

// Run the actual TypeScript modules with native/network boundaries replaced.
const load = (path, mocks, globals = {}) => {
  const exports = {}
  const code = ts.transpileModule(readFileSync(resolve(__dirname, '..', path), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  vm.runInNewContext(code, {
    exports,
    require: name => {
      assert.ok(name in mocks, `Missing mock: ${name}`)
      return mocks[name]
    },
    global: globals,
    console: { log() {} },
    setTimeout,
    clearTimeout,
  }, { filename: path })
  return exports
}
const constants = { LIST_IDS: { DOWNLOAD: 'download' } }
const song = id => ({ id, source: 'kw', name: id, singer: '', meta: { picUrl: 'https://example.com/cover' } })
const createResources = () => {
  const calls = []
  let audio = '/offline/a.mp3'
  let lyric = { lyric: '[00:01]local', rawlrcInfo: { lyric: '[00:01]local' } }
  const remote = Object.fromEntries(['getMusicUrl', 'getPicUrl', 'getLyricInfo'].map(name => [name, async() => {
    calls.push(name)
    return 'online'
  }]))
  const resources = load('src/core/music/index.ts', {
    './online': remote,
    './download': remote,
    './local': remote,
    '@/config/constant': constants,
    '@/core/offline': {
      getOfflineAudioPath: async() => audio,
      getOfflineLyricInfo: async() => lyric,
    },
  }, { i18n: { t: key => key } })
  return { resources, calls, setAudio: value => { audio = value }, setLyric: value => { lyric = value } }
}

test('download playback and refresh use local audio and lyrics without fetching artwork', async() => {
  const { resources, calls } = createResources()
  for (const isRefresh of [false, true]) {
    const options = { musicInfo: song('a'), listId: 'download', isRefresh }
    assert.equal(await resources.getMusicUrl(options), '/offline/a.mp3')
    assert.equal((await resources.getLyricInfo(options)).lyric, '[00:01]local')
    assert.equal(await resources.getPicPath(options), '')
  }
  assert.deepEqual(calls, [])
})

test('missing offline audio fails and missing lyrics stay empty, including refresh', async() => {
  const { resources, calls, setAudio, setLyric } = createResources()
  setAudio(null)
  setLyric(null)
  for (const isRefresh of [false, true]) {
    const options = { musicInfo: song('a'), listId: 'download', isRefresh }
    await assert.rejects(resources.getMusicUrl(options), /player__error/)
    assert.equal((await resources.getLyricInfo(options)).lyric, '')
  }
  assert.deepEqual(calls, [])
})

test('ordinary online lists retain their online fallback', async() => {
  const { resources, calls, setAudio, setLyric } = createResources()
  setAudio(null)
  setLyric(null)
  const options = { musicInfo: song('a'), listId: 'default' }
  assert.equal(await resources.getMusicUrl(options), 'online')
  assert.equal(await resources.getLyricInfo(options), 'online')
  assert.equal(await resources.getPicPath(options), 'online')
  assert.equal(calls.length, 3)
})

const createPlayer = () => {
  const list = ['a', 'b', 'c'].map(song)
  list[1].meta.toggleMusicInfo = song('online-alternative')
  const state = { playInfo: { playerListId: null, playerPlayIndex: -1 }, playMusicInfo: {}, musicInfo: {}, progress: { nowPlayTime: 0 }, playedList: [], tempPlayList: [] }
  const actions = {
    setMusicInfo: info => Object.assign(state.musicInfo, info),
    setPlayListId: id => { state.playInfo.playerListId = id },
    setPlayMusicInfo: (listId, musicInfo, isTempPlay) => { state.playMusicInfo = { listId, musicInfo, isTempPlay } },
    updatePlayIndex: (playIndex, playerPlayIndex) => Object.assign(state.playInfo, { playIndex, playerPlayIndex }),
  }
  const globals = { lx: { playerStatus: {}, gettingUrlId: '' }, i18n: { t: key => key }, app_event: new Proxy({}, { get: () => () => {} }) }
  const playInfo = load('src/core/player/playInfo.ts', {
    '@/store/player/action': { default: actions },
    '@/store/player/state': { default: state },
    '@/utils/listManage': { getListMusicSync: () => [] },
    '@/core/player/progress': { setProgress() {} },
    '@/config/constant': constants,
    '@/core/offline': { getOfflineMusicList: () => list },
  }, globals)
  const resourceCalls = []
  const played = []
  const player = load('src/core/player/player.ts', {
    '@/plugins/player': { isInitialized: () => true, setStop: async() => {}, setResource: (info, url) => played.push({ id: info.id, url }) },
    '@/core/player/playStatus': { setStatusText() {} },
    '@/store/player/state': { default: state },
    '@/store/setting/state': { default: { setting: { 'player.togglePlayMethod': 'listLoop' } } },
    '@/core/player/playInfo': playInfo,
    '@/core/player/playedList': { clearPlayedList: () => { state.playedList = [] } },
    '@/core/player/tempPlayList': { clearTempPlayeList: () => { state.tempPlayList = [] } },
    '@/core/music': Object.fromEntries(['getMusicUrl', 'getPicPath', 'getLyricInfo'].map(name => [name, async options => {
      resourceCalls.push({ name, ...options })
      return name == 'getLyricInfo' ? { lyric: '', rawlrcInfo: { lyric: '' } } : name == 'getPicPath' ? '' : '/offline/a.mp3'
    }])),
    '@/utils/message': { requestMsg: {} },
    '@/utils/common': { getRandom: () => 0 },
    './utils': { filterList: async({ list, playerMusicInfo }) => ({ filteredList: list, playerIndex: list.indexOf(playerMusicInfo) }) },
    'react-native-background-timer': { default: { setTimeout: () => 1, clearTimeout() {} } },
    '@/utils/tools': { debounceBackgroundTimer: fn => fn },
    '@/config/constant': constants,
    '@/core/list': {},
    '@/core/dislikeList': {},
    'react-native': { Platform: { OS: 'ios' } },
  }, globals)
  return { player, playInfo, state, list, resourceCalls, played }
}
const flush = () => new Promise(resolve => setImmediate(resolve))

test('click selects full offline queue, uses correct index and skips saved online alternative', async() => {
  const { player, playInfo, state, list, resourceCalls, played } = createPlayer()
  state.tempPlayList.push({ musicInfo: song('queued-online') })
  await player.playListById('download', 'b')
  await flush()
  assert.equal(state.playInfo.playerListId, 'download')
  assert.equal(state.playInfo.playerPlayIndex, 1)
  assert.equal(playInfo.getList('download').length, 3)
  assert.equal(state.tempPlayList.length, 0)
  assert.equal(state.musicInfo.pic, '')
  assert.ok(resourceCalls.every(call => call.listId == 'download' && call.musicInfo.id == 'b'))
  player.setMusicUrl(list[1], true)
  await flush()
  assert.ok(resourceCalls.some(call => call.name == 'getMusicUrl' && call.isRefresh && call.listId == 'download'))
  await player.playNext()
  await flush()
  assert.equal(state.playMusicInfo.musicInfo.id, 'c')
  assert.equal(state.playInfo.playerPlayIndex, 2)
  await player.playPrev()
  await flush()
  assert.equal(state.playMusicInfo.musicInfo.id, 'b')
  assert.deepEqual(played.map(info => info.id), ['b', 'b', 'c', 'b'])
})

test('offline queue index follows new downloads and initial artwork never contains remote URL', () => {
  const { playInfo, state, list } = createPlayer()
  playInfo.setPlayListId('download')
  playInfo.setPlayMusicInfo('download', list[1])
  assert.equal(state.musicInfo.pic, null)
  list.unshift(song('new'))
  playInfo.updatePlayIndex()
  assert.equal(state.playInfo.playerPlayIndex, 2)
})

test('offline playback never preloads or probes network URLs', async() => {
  const handlers = {}
  let calls = 0
  const unexpected = () => { calls++; throw new Error('Unexpected network/preload call') }
  const init = load('src/core/init/player/preloadNextMusic.ts', {
    '@/config/constant': constants,
    '@/core/music': { getMusicUrl: unexpected },
    '@/core/player/player': { getNextPlayMusicInfo: unexpected },
    '@/utils/request': { checkUrl: unexpected },
    '@/store/player/state': { default: { playMusicInfo: { listId: 'download' } } },
    '@/plugins/player/utils': { isCached: unexpected },
  }, {
    app_event: { on() {} },
    state_event: { on: (event, fn) => { handlers[event] = fn } },
  }).default
  init()
  handlers.playProgressChanged({ maxPlayTime: 100, nowPlayTime: 95 })
  await flush()
  assert.equal(calls, 0)
})

test('startup restores saved offline queue position without loading ordinary lists', async() => {
  const calls = []
  const saved = { listId: 'download', index: 1, time: 10 }
  const globals = { lx: {} }
  const init = load('src/core/init/player/playInfo.ts', {
    '@/utils/data': { getPlayInfo: async() => saved },
    '@/config/constant': constants,
    '@/core/player/playInfo': { getList: () => [song('a'), song('b')] },
    '@/core/list': { getListMusics: () => assert.fail('Offline restore must not load ordinary lists') },
    '@/core/player/player': { playList: async(...args) => calls.push(args) },
  }, globals).default
  await init({})
  assert.deepEqual(calls, [['download', 1]])
  assert.equal(globals.lx.restorePlayInfo, saved)
})

const createDownloadActions = ({ confirm = true, playingId = null } = {}) => {
  const calls = []
  const state = { playMusicInfo: { musicInfo: playingId ? song(playingId) : null }, tempPlayList: [] }
  const lists = { default: ['a'], love: ['a'], g1: ['a', 'b', 'c'], g2: ['c'] }
  const hooks = {}
  const actions = load('src/screens/Home/Views/Download/listAction.ts', {
    '@/config/constant': constants,
    '@/core/player/player': { playListById() {}, resetRandomNextMusicInfo() {}, playNext: async() => { calls.push('playNext') } },
    '@/core/player/playInfo': { updatePlayIndex: () => { calls.push('updatePlayIndex') } },
    '@/core/player/tempPlayList': {
      addTempPlayList: list => state.tempPlayList.push(...list),
      removeTempPlayList: index => state.tempPlayList.splice(index, 1),
    },
    '@/core/offline': { removeOfflineMulti: async ids => { calls.push(`remove:${[...ids].join()}`) } },
    '@/core/list': {
      getListMusics: async id => lists[id].map(song),
      removeListMusics: async(id, ids) => {
        lists[id] = lists[id].filter(m => !ids.includes(m))
        calls.push(`list:${id}:${[...ids].join()}`)
        hooks.onListRemove?.()
      },
    },
    '@/store/list/state': { default: { userList: [{ id: 'g1' }, { id: 'g2' }] } },
    '@/store/player/state': { default: state },
    '@/utils/tools': { confirmDialog: async() => confirm },
  }, { i18n: { t: key => key } })
  return { actions, state, calls, lists, hooks }
}

test('downloaded songs are queued for play later as offline-only', () => {
  const { actions, state } = createDownloadActions()
  actions.handlePlayLater([song('a'), song('b')])
  assert.deepEqual(state.tempPlayList.map(m => [m.listId, m.musicInfo.id]), [['download', 'a'], ['download', 'b']])
})

test('deleting downloads drops queued copies and removes songs before skipping the playing one', async() => {
  const { actions, state, calls } = createDownloadActions({ playingId: 'a' })
  actions.handlePlayLater(['a', 'b', 'c'].map(song))
  state.tempPlayList.push({ listId: '', musicInfo: song('a') })
  assert.equal(await actions.handleRemoveMulti([song('a'), song('b')]), true)
  assert.deepEqual(state.tempPlayList.map(m => [m.listId, m.musicInfo.id]), [['download', 'c'], ['', 'a']])
  assert.deepEqual(calls, ['remove:a,b', 'list:g1:a,b', 'updatePlayIndex', 'playNext'])
})

test('cancelling the delete confirmation changes nothing', async() => {
  const { actions, state, calls } = createDownloadActions({ confirm: false, playingId: 'a' })
  actions.handlePlayLater([song('a')])
  assert.equal(await actions.handleRemoveMulti([song('a')]), false)
  assert.equal(state.tempPlayList.length, 1)
  assert.deepEqual(calls, [])
})

test('deleting downloads removes songs from every user list but keeps built-in lists', async() => {
  const { actions, lists } = createDownloadActions()
  await actions.handleRemove(song('a'))
  assert.deepEqual(lists, { default: ['a'], love: ['a'], g1: ['b', 'c'], g2: ['c'] })
})

test('deleting does not skip twice when the list watcher already switched songs', async() => {
  const { actions, state, calls, hooks } = createDownloadActions({ playingId: 'a' })
  hooks.onListRemove = () => { state.playMusicInfo = { musicInfo: song('c') } }
  await actions.handleRemove(song('a'))
  assert.ok(!calls.includes('playNext'))
})

const createDownloader = ({ onDownload, getUrl = async() => 'https://example.com/a.mp3', getLyric = async() => null }) => {
  const progress = []
  const removed = []
  const stopped = []
  const toasts = []
  const tasks = new Set()
  const list = {}
  let jobId = 0
  const noop = async() => {}
  const offline = load('src/core/offline.ts', {
    '@/utils/fs': {
      privateStorageDirectoryPath: '/data',
      extname: () => 'mp3',
      mkdir: noop,
      unlink: async path => { removed.push(path) },
      moveFile: noop,
      stat: async() => ({ size: 200 }),
      stopDownload: id => stopped.push(id),
      downloadFile: (url, path, options) => ({ jobId: ++jobId, promise: onDownload(options, path) }),
    },
    './music/online': { getMusicUrl: getUrl, getLyricInfo: getLyric },
    './music/utils': { TRY_QUALITYS_LIST: [] },
    './music/local': {},
    '@/utils/lrcTools': {},
    '@/utils/data': { saveOfflineList: noop },
    '@/store/offline': {
      state: { list },
      action: {
        getStatus: id => list[id] ? 'downloaded' : tasks.has(id) ? 'downloading' : 'none',
        startTask: id => tasks.add(id),
        setTaskProgress: (id, value) => progress.push(value),
        addOfflineItem: (id, info) => { list[id] = info; tasks.delete(id) },
        removeTask: id => tasks.delete(id),
      },
    },
    '@/utils/tools': { toast: msg => toasts.push(msg) },
    '@/utils/log': { log: { error() {} } },
  }, { lx: { qualityList: {} }, i18n: { t: key => key } })
  return { ...offline, progress, removed, stopped, toasts, tasks, list }
}
const downloadSong = { ...song('a'), meta: { _qualitys: {} } }

test('song download reports percentage progress, including the iOS begin requirement', async() => {
  const d = createDownloader({
    onDownload: async options => {
      // react-native-fs on iOS never emits progress without a begin callback
      if (options.begin) {
        for (const [contentLength, bytesWritten] of [[-1, 10], [200, 50], [200, 51], [200, 100], [200, 200]]) {
          options.progress({ contentLength, bytesWritten })
        }
      }
      return { statusCode: 200 }
    },
  })
  await d.downloadMusic(downloadSong)
  assert.deepEqual(d.progress, [25, 50, 99])
  assert.deepEqual(Object.keys(d.list), ['a'])
  assert.equal(d.cancelDownload('a'), false)
})

test('an interrupted iOS download fails instead of hanging forever', async() => {
  const d = createDownloader({
    onDownload: options => {
      setImmediate(options.resumable)
      return new Promise(() => {})
    },
  })
  await d.downloadMusic(downloadSong)
  assert.equal(d.tasks.size, 0)
  assert.deepEqual(d.toasts, ['download_failed'])
})

test('cancelling a stuck transfer stops it, drops the task and deletes the partial file', async() => {
  let tempPath
  const d = createDownloader({
    onDownload: (options, path) => {
      tempPath = path
      return new Promise((resolve, reject) => { d.abort = () => reject(new Error('aborted')) })
    },
  })
  const promise = d.downloadMusic(downloadSong)
  await flush()
  assert.equal(d.cancelDownload('a'), true)
  assert.equal(d.tasks.size, 0)
  assert.deepEqual(d.stopped, [1])
  d.abort()
  await promise
  assert.ok(d.removed.includes(tempPath))
  assert.deepEqual(d.toasts, [])
  assert.deepEqual(d.list, {})
})

test('cancelling while the URL is unresolved never starts the transfer and allows a retry', async() => {
  const resolvers = []
  let transfers = 0
  const d = createDownloader({
    getUrl: () => new Promise(resolve => resolvers.push(resolve)),
    onDownload: async() => { transfers++; return { statusCode: 200 } },
  })
  const first = d.downloadMusic(downloadSong)
  d.cancelDownload('a')
  const second = d.downloadMusic(downloadSong)
  resolvers[0]('https://example.com/a.mp3')
  await first
  assert.equal(transfers, 0)
  assert.equal(d.tasks.size, 1)
  resolvers[1]('https://example.com/a.mp3')
  await second
  assert.equal(transfers, 1)
  assert.deepEqual(Object.keys(d.list), ['a'])
})

test('cancelling while lyrics are saved deletes the finished audio file', async() => {
  let finishLyric
  const d = createDownloader({
    onDownload: async() => ({ statusCode: 200 }),
    getLyric: () => new Promise(resolve => { finishLyric = resolve }),
  })
  const promise = d.downloadMusic(downloadSong)
  await flush()
  d.removed.length = 0
  d.cancelDownload('a')
  finishLyric(null)
  await promise
  assert.deepEqual(d.removed, ['/data/offline/a.mp3', '/data/offline/a.lrc'])
  assert.deepEqual(d.list, {})
})
