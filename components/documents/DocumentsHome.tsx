import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, RefreshControl, Linking, Alert, Image,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { fetchDocuments, downloadDocument } from '@/store/slices/documents';
import { Document } from '@/types';
import { BRAND_PURPLE } from '@/constants/authTheme';
import { Tint, useDashboardTheme } from '@/constants/dashboardTheme';
import { formatLong } from '@/utils/format';
import { ThemedStatusBar } from '@/components/shared/ThemedStatusBar';
import { SearchField } from '@/components/shared/ListControls';
import { BottomGlow } from '@/components/splash/BottomGlow';
import { ActionSheet, SheetAction } from '@/components/settings/ActionSheet';
import { useNotify } from '@/components/settings/parts';
import { extensionOf, iconFor } from './Documents';

const RECENT_COUNT = 4;
const IMAGE_EXTS = ['PNG', 'JPG', 'JPEG', 'GIF', 'WEBP'];

type TabKey = 'all' | 'project' | 'shared' | 'mine';
const TABS: { key: TabKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'project', label: 'Project Files' },
  { key: 'shared', label: 'Shared' },
  { key: 'mine', label: 'My Files' },
];

// Project Files: uploaded to the project. Shared: attached in a project's chat room.
// My Files: files the person can manage (the flag the web uses to allow deleting a file).
const matchesTab = (d: Document, tab: TabKey) =>
  tab === 'all' ||
  (tab === 'project' && d.source === 'project') ||
  (tab === 'shared' && d.source === 'conversation') ||
  (tab === 'mine' && !!d.is_owner);

const EMPTY_TEXT: Record<TabKey, string> = {
  all: 'No documents have been uploaded yet.',
  project: 'No project files yet.',
  shared: 'Nothing has been shared in your project chats yet.',
  mine: 'You have no files of your own yet.',
};

export const DocumentsHome = () => {
  const dispatch = useAppDispatch();
  const theme = useDashboardTheme();
  const notify = useNotify();
  const insets = useSafeAreaInsets();
  const light = theme.scheme === 'light';
  const { documents } = useAppSelector((s) => s.document);
  const { pending } = useAppSelector((s) => s.asyncActions.fetchDocuments);

  const [tab, setTab] = useState<TabKey>('all');
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState<Record<string, boolean>>({});
  const [downloading, setDownloading] = useState(false);
  const [sheet, setSheet] = useState<{ title: string; subtitle?: string; actions: SheetAction[] } | null>(null);

  const reload = () => dispatch(fetchDocuments() as any);
  useEffect(() => { reload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter(
      (d) =>
        matchesTab(d, tab) &&
        (!q ||
          d.document_name?.toLowerCase().includes(q) ||
          d.type?.toLowerCase().includes(q) ||
          d.project_name?.toLowerCase().includes(q))
    );
  }, [documents, tab, search]);

  const shown = search.trim() ? filtered.slice(0, 20) : filtered.slice(0, RECENT_COUNT);
  const selected = shown.find((d) => d.id === selectedId) ?? shown[0];

  const tintOf = (tone: string): Tint => (theme.palette as any)[tone];
  const meta = (d: Document) => [d.file_size_formatted, formatLong(d.date_uploaded || d.created_at)].filter(Boolean);

  const open = (d: Document) =>
    Linking.openURL(d.file_url).catch(() => Alert.alert('Error', 'Unable to open this file.'));

  const download = async (d: Document) => {
    setDownloading(true);
    try {
      const ok = await downloadDocument(d.file_url, d.document_name);
      if (!ok) Alert.alert('Error', 'Could not download file. Try opening it in your browser.');
    } finally {
      setDownloading(false);
    }
  };

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/(app)/more' as any));
  const viewAll = () => router.push('/(app)/documents/all' as any);

  const rowActions = (d: Document) =>
    setSheet({
      title: d.document_name,
      subtitle: [extensionOf(d), d.project_name].filter(Boolean).join(' · '),
      actions: [
        { label: 'Preview', icon: 'eye-outline', onPress: () => setSelectedId(d.id) },
        { label: 'Open', icon: 'open-outline', onPress: () => open(d) },
        { label: 'Download', icon: 'download-outline', onPress: () => download(d) },
      ],
    });

  const menuActions = () =>
    setSheet({
      title: 'Documents',
      actions: [
        { label: 'View all documents', icon: 'list-outline', onPress: viewAll },
        { label: 'Refresh', icon: 'refresh-outline', onPress: reload },
      ],
    });

  const tabBg = light ? '#EEF0FB' : 'rgba(255,255,255,0.06)';
  const accentText = light ? BRAND_PURPLE : theme.tabBar.active;

  const FileTile = ({ d, size = 40 }: { d: Document; size?: number }) => {
    const { icon, tone } = iconFor(extensionOf(d));
    const tint = tintOf(tone);
    return (
      <View style={[styles.tile, { width: size, height: size, backgroundColor: tint.bg }]}>
        <Ionicons name={icon} size={size * 0.46} color={tint.icon} />
      </View>
    );
  };

  const MetaLine = ({ d }: { d: Document }) => (
    <View style={styles.metaLine}>
      {meta(d).map((m) => <Text key={m} style={{ color: theme.muted, fontSize: 9.5 }}>{m}</Text>)}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <ThemedStatusBar style={theme.statusBar} />
      {theme.glow && <BottomGlow color={BRAND_PURPLE} opacity={0.22} />}
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 20 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={pending} onRefresh={reload} tintColor={BRAND_PURPLE} />}
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={goBack} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={24} color={theme.text} />
          </TouchableOpacity>
          <Text style={[styles.title, { color: theme.text }]}>Documents</Text>
          <TouchableOpacity
            onPress={() => { setSearching((s) => !s); if (searching) setSearch(''); }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Search documents"
          >
            <Ionicons name={searching ? 'close' : 'search-outline'} size={22} color={theme.muted} />
          </TouchableOpacity>
          <TouchableOpacity onPress={menuActions} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="More options">
            <Ionicons name="ellipsis-vertical" size={20} color={theme.text} />
          </TouchableOpacity>
        </View>

        {searching && (
          <View style={{ marginTop: 14 }}>
            <SearchField value={search} onChangeText={setSearch} placeholder="Search documents by name..." />
          </View>
        )}

        {/* Tabs */}
        <View style={[styles.tabs, { backgroundColor: tabBg }]}>
          {TABS.map((t) => {
            const on = tab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                onPress={() => setTab(t.key)}
                activeOpacity={0.8}
                style={[styles.tab, on && { backgroundColor: BRAND_PURPLE }]}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Text
                  style={{ color: on ? '#FFFFFF' : theme.muted, fontSize: 11.5, fontWeight: on ? '700' : '500' }}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Upload */}
        <View
          style={[
            styles.upload,
            { borderColor: BRAND_PURPLE, backgroundColor: light ? '#F4F1FC' : 'rgba(115,75,169,0.12)' },
          ]}
        >
          <Ionicons name="cloud-upload-outline" size={36} color={accentText} />
          <Text style={{ color: theme.text, fontSize: 15, fontWeight: '700', marginTop: 6 }}>Upload Document</Text>
          <Text style={{ color: theme.muted, fontSize: 10.5, marginTop: 4 }}>Tap to choose a file from your phone</Text>
          <TouchableOpacity
            onPress={() => notify('Uploading from your phone is coming soon.')}
            activeOpacity={0.85}
            style={styles.chooseBtn}
            accessibilityLabel="Choose file"
          >
            <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '600' }}>Choose File</Text>
          </TouchableOpacity>
        </View>

        {/* Recent documents */}
        <View style={styles.sectionRow}>
          <Text style={{ color: theme.text, fontSize: 15, fontWeight: '700' }}>
            {search.trim() ? `Results (${filtered.length})` : 'Recent Documents'}
          </Text>
          <TouchableOpacity onPress={viewAll} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={styles.viewAll}>
            <Text style={{ color: accentText, fontSize: 12.5, fontWeight: '600' }}>View all</Text>
            <Ionicons name="chevron-forward" size={14} color={accentText} />
          </TouchableOpacity>
        </View>

        {shown.length === 0 ? (
          <Text style={[styles.empty, { color: theme.muted }]}>
            {pending
              ? 'Loading documents…'
              : search.trim()
                ? 'No documents match your search.'
                : EMPTY_TEXT[tab]}
          </Text>
        ) : (
          shown.map((d) => {
            const on = selected?.id === d.id;
            return (
              <TouchableOpacity
                key={d.id}
                activeOpacity={0.8}
                onPress={() => setSelectedId(d.id)}
                style={[
                  styles.row,
                  { backgroundColor: theme.card, borderColor: on ? BRAND_PURPLE : theme.cardBorder },
                ]}
                accessibilityLabel={`${d.document_name}, preview`}
              >
                <FileTile d={d} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: theme.text, fontSize: 12.5, fontWeight: '600' }} numberOfLines={2}>{d.document_name}</Text>
                  <MetaLine d={d} />
                </View>
                <TouchableOpacity
                  onPress={() => rowActions(d)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  accessibilityLabel={`Actions for ${d.document_name}`}
                >
                  <Ionicons name="ellipsis-horizontal" size={20} color={theme.muted} />
                </TouchableOpacity>
              </TouchableOpacity>
            );
          })
        )}

        {/* Preview */}
        {!!selected && (
          <View style={[styles.preview, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
            <Text style={{ color: theme.text, fontSize: 15, fontWeight: '700', marginBottom: 12 }}>Preview</Text>
            <View style={[styles.previewInner, { backgroundColor: light ? '#F6F5FD' : 'rgba(255,255,255,0.04)' }]}>
              <View style={styles.previewHead}>
                <FileTile d={selected} size={36} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: theme.text, fontSize: 12.5, fontWeight: '600' }} numberOfLines={2}>{selected.document_name}</Text>
                  <MetaLine d={selected} />
                </View>
              </View>

              {IMAGE_EXTS.includes(extensionOf(selected)) && !imageFailed[selected.id] && !!selected.file_url ? (
                <Image
                  source={{ uri: selected.file_url }}
                  style={styles.previewImage}
                  resizeMode="contain"
                  onError={() => setImageFailed((f) => ({ ...f, [selected.id]: true }))}
                />
              ) : (
                <View style={[styles.previewPage, { backgroundColor: light ? '#FFFFFF' : 'rgba(255,255,255,0.06)' }]}>
                  <Ionicons name={iconFor(extensionOf(selected)).icon} size={30} color={accentText} />
                  <Text style={{ color: theme.muted, fontSize: 11, textAlign: 'center', marginTop: 8, paddingHorizontal: 16 }}>
                    A preview isn’t available for this file in the app. Tap Open to view it.
                  </Text>
                </View>
              )}
            </View>

            <View style={styles.previewButtons}>
              <TouchableOpacity
                onPress={() => download(selected)}
                disabled={downloading}
                activeOpacity={0.8}
                style={[styles.pBtn, { backgroundColor: light ? '#ECE8F7' : 'rgba(255,255,255,0.08)', flex: 1 }]}
              >
                <Ionicons name="download-outline" size={16} color={accentText} />
                <Text style={{ color: accentText, fontSize: 13.5, fontWeight: '600' }}>{downloading ? 'Saving…' : 'Download'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => open(selected)}
                activeOpacity={0.85}
                style={[styles.pBtn, { backgroundColor: BRAND_PURPLE, flex: 1.4 }]}
              >
                <Ionicons name="open-outline" size={16} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '600' }}>Open</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>

      <ActionSheet
        visible={!!sheet}
        title={sheet?.title ?? ''}
        subtitle={sheet?.subtitle}
        actions={sheet?.actions ?? []}
        onClose={() => setSheet(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 36 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, marginLeft: 4 },
  title: { flex: 1, fontSize: 22, fontWeight: '700' },
  tabs: { flexDirection: 'row', borderRadius: 14, padding: 4, marginTop: 16, gap: 4 },
  tab: { flex: 1, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  upload: {
    borderWidth: 1, borderStyle: 'dashed', borderRadius: 16, alignItems: 'center',
    paddingTop: 22, paddingBottom: 20, paddingHorizontal: 20, marginTop: 16,
  },
  chooseBtn: {
    marginTop: 16, backgroundColor: BRAND_PURPLE, height: 42, minWidth: 190, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24,
  },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
  viewAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  empty: { textAlign: 'center', fontSize: 13, marginVertical: 28, paddingHorizontal: 24 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 10 },
  tile: { borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  metaLine: { flexDirection: 'row', gap: 18, marginTop: 6 },
  preview: { borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 14 },
  previewInner: { borderRadius: 12, padding: 12 },
  previewHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  previewImage: { width: '100%', height: 200, borderRadius: 8 },
  previewPage: { borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 34 },
  previewButtons: { flexDirection: 'row', gap: 12, marginTop: 14 },
  pBtn: { height: 44, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
