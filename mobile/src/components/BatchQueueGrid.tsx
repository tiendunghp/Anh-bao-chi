import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useAppTheme } from '../theme/ThemeContext';
import { LocalQueueItem } from '../types';
import { GlassCard } from './GlassCard';

interface BatchQueueGridProps {
  items: LocalQueueItem[];
  isProcessing: boolean;
  onRemoveItem: (localId: string) => void;
  onClearAll: () => void;
  onOpenCompare: (item: LocalQueueItem) => void;
}

export const BatchQueueGrid: React.FC<BatchQueueGridProps> = ({
  items,
  isProcessing,
  onRemoveItem,
  onClearAll,
  onOpenCompare,
}) => {
  const { isGlass, palette } = useAppTheme();

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Text style={[styles.sectionTitle, { color: palette.muted }]}>HÀNG ĐỢI HÀNG LOẠT</Text>
          <View
            style={[
              styles.countBadge,
              {
                backgroundColor: isGlass ? palette.glassPillFill : palette.surfaceSecondary,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={[styles.countText, { color: palette.text }]}>{items.length} mục</Text>
          </View>
        </View>

        {items.length > 0 && !isProcessing && (
          <TouchableOpacity onPress={onClearAll}>
            <Text style={[styles.clearText, { color: palette.muted }]}>Xóa hết</Text>
          </TouchableOpacity>
        )}
      </View>

      {items.length === 0 ? (
        <GlassCard style={styles.emptyCard}>
          <View style={styles.emptyInner}>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>Chưa có ảnh nào</Text>
            <Text style={[styles.emptySub, { color: palette.muted }]}>
              Chọn ảnh từ Album / thẻ nhớ RAW hoặc dán link thư mục Google Drive ở phía trên.
            </Text>
          </View>
        </GlassCard>
      ) : (
        <View style={styles.grid}>
          {items.map((item) => {
            const canCompare = item.status === 'done' && Boolean(item.afterUrl);
            const previewUri = item.status === 'done' && item.afterUrl ? item.afterUrl : item.uri;

            return (
              <TouchableOpacity
                key={item.localId}
                activeOpacity={canCompare ? 0.8 : 1}
                onPress={() => {
                  if (canCompare) onOpenCompare(item);
                }}
                style={styles.gridCell}
              >
                <GlassCard borderRadius={18}>
                  <View style={styles.thumbBox}>
                    {previewUri && (item.status === 'done' || (item.kind !== 'raw' && item.kind !== 'drive_link')) ? (
                      <Image source={{ uri: previewUri }} style={styles.thumbImg} resizeMode="cover" />
                    ) : (
                      <View style={[styles.rawPlaceholder, { backgroundColor: palette.surfaceSecondary }]}>
                        <Text style={[styles.rawExt, { color: palette.text }]}>{item.format}</Text>
                        <Text style={[styles.rawSub, { color: palette.muted }]}>
                          {item.kind === 'drive_link' ? 'Link Drive' : 'RAW Server'}
                        </Text>
                      </View>
                    )}

                    <View style={styles.formatPill}>
                      <Text style={styles.formatText}>{item.format}</Text>
                    </View>

                    {!isProcessing && (
                      <TouchableOpacity
                        onPress={() => onRemoveItem(item.localId)}
                        style={styles.removeBtn}
                      >
                        <Text style={styles.removeBtnText}>×</Text>
                      </TouchableOpacity>
                    )}

                    {canCompare && (
                      <View style={styles.compareBadge}>
                        <Text style={styles.compareBadgeText}>So sánh ⇄</Text>
                      </View>
                    )}

                    {item.status === 'processing' && (
                      <View style={styles.progressTrack}>
                        <View
                          style={[
                            styles.progressFill,
                            { width: `${item.progress}%`, backgroundColor: palette.accent },
                          ]}
                        />
                      </View>
                    )}
                  </View>

                  <View style={styles.meta}>
                    <Text style={[styles.fileName, { color: palette.text }]} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <View
                      style={[
                        styles.statusPill,
                        {
                          backgroundColor:
                            item.status === 'done'
                              ? palette.success
                              : item.status === 'failed'
                                ? palette.danger
                                : item.status === 'processing'
                                  ? palette.accent
                                  : isGlass
                                    ? palette.glassPillFill
                                    : palette.surfaceSecondary,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusText,
                          {
                            color:
                              item.status === 'queued' ? palette.muted : '#ffffff',
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {item.stepLabel}
                      </Text>
                    </View>
                  </View>
                </GlassCard>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    gap: 10,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  countText: {
    fontSize: 12,
    fontWeight: '600',
  },
  clearText: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyCard: {},
  emptyInner: {
    paddingVertical: 26,
    paddingHorizontal: 18,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  gridCell: {
    width: '48.2%',
  },
  thumbBox: {
    aspectRatio: 4 / 3,
    backgroundColor: '#11151d',
    position: 'relative',
    overflow: 'hidden',
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  rawPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  rawExt: {
    fontSize: 15,
    fontWeight: '800',
  },
  rawSub: {
    fontSize: 12,
  },
  formatPill: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  formatText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  removeBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.68)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 17,
  },
  compareBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  compareBadgeText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  progressTrack: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  progressFill: {
    height: '100%',
  },
  meta: {
    padding: 8,
    gap: 6,
  },
  fileName: {
    fontSize: 12,
    fontWeight: '600',
  },
  statusPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
