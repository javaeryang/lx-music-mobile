import { useState, useRef, useImperativeHandle, forwardRef } from 'react'
import { View } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Text from '@/components/common/Text'
import Input, { type InputType } from '@/components/common/Input'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import listState from '@/store/list/state'
import { createStyle } from '@/utils/tools'

interface ListPositionModalProps {
  /** position 从 0 开始 */
  onUpdatePosition: (listInfo: LX.List.UserListInfo, position: number) => void
}
export interface ListPositionModalType {
  show: (listInfo: LX.List.UserListInfo) => void
}

export default forwardRef<ListPositionModalType, ListPositionModalProps>(({ onUpdatePosition }, ref) => {
  const t = useI18n()
  const theme = useTheme()
  const alertRef = useRef<ConfirmAlertType>(null)
  const inputRef = useRef<InputType>(null)
  const [listInfo, setListInfo] = useState<LX.List.UserListInfo | null>(null)
  const [text, setText] = useState('')

  useImperativeHandle(ref, () => ({
    show(listInfo) {
      setListInfo(listInfo)
      setText('')
      requestAnimationFrame(() => {
        alertRef.current?.setVisible(true)
        setTimeout(() => {
          inputRef.current?.focus()
        }, 300)
      })
    },
  }))

  const handleConfirm = () => {
    if (!listInfo) return
    const value = text.trim()
    const num = /^\d+$/.test(value) ? parseInt(value) : 0
    if (num < 1) {
      setText('')
      return
    }
    alertRef.current?.setVisible(false)
    // 超出范围时移到最后
    onUpdatePosition(listInfo, Math.min(num, listState.userList.length) - 1)
  }

  return (
    listInfo
      ? <ConfirmAlert ref={alertRef} onConfirm={handleConfirm}>
          <View style={styles.content}>
            <Text style={styles.title}>{t('list_change_position_title', { name: listInfo.name, num: listState.userList.length })}</Text>
            <Input
              ref={inputRef}
              placeholder={t('change_position_tip')}
              value={text}
              onChangeText={setText}
              keyboardType="number-pad"
              style={{ ...styles.input, backgroundColor: theme['c-primary-input-background'] }}
            />
          </View>
        </ConfirmAlert>
      : null
  )
})

const styles = createStyle({
  content: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'column',
  },
  title: {
    marginBottom: 5,
  },
  input: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 260,
    borderRadius: 4,
  },
})
