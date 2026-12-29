import { View, TouchableOpacity } from 'react-native'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { sizeFormate } from '@/utils/common'
import { BorderWidths } from '@/theme'
import { scaleSizeH } from '@/utils/pixelRatio'

export const HEADER_HEIGHT = scaleSizeH(38)

export default ({ stats, isMultiSelectMode, onEnterSelectMode, onSelectAll }: {
  stats: LX.Offline.Stats
  isMultiSelectMode: boolean
  onEnterSelectMode: () => void
  onSelectAll: () => void
}) => {
  const t = useI18n()
  const theme = useTheme()

  return (
    <View style={{ ...styles.container, height: HEADER_HEIGHT, borderBottomColor: theme['c-border-background'] }}>
      <Text size={13} color={theme['c-font-label']} numberOfLines={1}>
        {t('download_stats', { count: stats.count, size: sizeFormate(stats.size) })}
      </Text>
      {
        stats.count && !isMultiSelectMode
          ? (
              <View style={styles.btns}>
                <TouchableOpacity onPress={onEnterSelectMode} style={styles.btn} accessibilityRole="button">
                  <Text size={13} color={theme['c-button-font']}>{t('download_select')}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={onSelectAll} style={styles.btn} accessibilityRole="button">
                  <Text size={13} color={theme['c-button-font']}>{t('list_select_all')}</Text>
                </TouchableOpacity>
              </View>
            )
          : null
      }
    </View>
  )
}

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 15,
    paddingRight: 5,
    borderBottomWidth: BorderWidths.normal,
  },
  btns: {
    flexDirection: 'row',
    height: '100%',
  },
  btn: {
    paddingLeft: 12,
    paddingRight: 12,
    height: '100%',
    justifyContent: 'center',
  },
})
