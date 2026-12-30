import { LIST_IDS } from '@/config/constant'
import { playListById, playNext, resetRandomNextMusicInfo } from '@/core/player/player'
import { updatePlayIndex } from '@/core/player/playInfo'
import { addTempPlayList, removeTempPlayList } from '@/core/player/tempPlayList'
import { cancelDownload, removeOfflineMulti } from '@/core/offline'
import { getListMusics, removeListMusics } from '@/core/list'
import listState from '@/store/list/state'
import playerState from '@/store/player/state'
import { confirmDialog } from '@/utils/tools'

export const handlePlay = (musicInfo: LX.Music.MusicInfoOnline) => {
  void playListById(LIST_IDS.DOWNLOAD, musicInfo.id)
}

/** 带上 DOWNLOAD 列表 id，轮到播放时只读本地文件 */
export const handlePlayLater = (list: LX.Music.MusicInfoOnline[]) => {
  if (!list.length) return
  addTempPlayList(list.map(musicInfo => ({ listId: LIST_IDS.DOWNLOAD, musicInfo })))
}

/** 稍后播放里的离线歌曲只能读本地文件，文件删除后需一并移出 */
const removeFromTempPlayList = (ids: Set<string>) => {
  for (let i = playerState.tempPlayList.length - 1; i > -1; i--) {
    const { listId, musicInfo } = playerState.tempPlayList[i]
    if (listId == LIST_IDS.DOWNLOAD && ids.has(musicInfo.id)) removeTempPlayList(i)
  }
}

/** 从所有自建列表移出，不处理试听列表与我的收藏 */
const removeFromUserLists = async(ids: Set<string>) => {
  for (const { id: listId } of [...listState.userList]) {
    const removeIds = (await getListMusics(listId)).filter(m => ids.has(m.id)).map(m => m.id)
    if (removeIds.length) await removeListMusics(listId, removeIds)
  }
}

/**
 * 删除音频与歌词文件，并从所有自建列表移出。
 * 索引在 removeOfflineMulti 内同步移除，之后再切歌，避免切到同一批被删除的歌曲
 */
const removeMusics = async(ids: string[]) => {
  const idSet = new Set(ids)
  removeFromTempPlayList(idSet)
  const removePromise = removeOfflineMulti(ids)
  await removeFromUserLists(idSet)
  // 移出列表期间 watchList 可能已经切过歌，需在此时才读取正在播放的歌曲，避免重复切歌
  const playingId = playerState.playMusicInfo.musicInfo?.id
  if (playingId && idSet.has(playingId)) {
    // offline_changed 是异步派发的，切歌前需先手动同步播放位置，否则会多跳一首
    resetRandomNextMusicInfo()
    updatePlayIndex()
    await playNext()
  }
  await removePromise
}

/** 删除正在下载的任务及其文件 */
export const handleRemoveTask = async(musicInfo: LX.Music.MusicInfoOnline) => {
  const confirm = await confirmDialog({
    message: global.i18n.t('download_cancel_tip', { name: musicInfo.name }),
    confirmButtonText: global.i18n.t('download_delete'),
  })
  if (!confirm) return
  // 确认期间可能刚好下载完成，此时删除下载好的文件
  if (!cancelDownload(musicInfo.id)) await removeOfflineMulti([musicInfo.id])
}

export const handleRemove = async(musicInfo: LX.Music.MusicInfoOnline) => {
  const confirm = await confirmDialog({
    message: global.i18n.t('download_remove_tip', { name: musicInfo.name }),
    confirmButtonText: global.i18n.t('download_delete'),
  })
  if (!confirm) return
  await removeMusics([musicInfo.id])
}

/** @returns 是否已删除，取消时为 false */
export const handleRemoveMulti = async(list: LX.Music.MusicInfoOnline[]) => {
  if (!list.length) return false
  const confirm = await confirmDialog({
    message: global.i18n.t('download_remove_multi_tip', { num: list.length }),
    confirmButtonText: global.i18n.t('download_delete'),
  })
  if (!confirm) return false
  await removeMusics(list.map(m => m.id))
  return true
}
