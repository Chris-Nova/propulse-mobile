import React, { useEffect, useState } from 'react';
import {
  View, Text, TextInput, StyleSheet, ScrollView, KeyboardAvoidingView, Platform,
  TouchableOpacity, Alert, ActivityIndicator,
} from 'react-native';
import { router } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import { isEqual } from 'lodash';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { store } from '@/store';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import {
  updateProjectModel, updateMilestoneModel, resetMilestoneModel, setProjectModel, setModelFiles,
} from '@/store/reducers/project';
import { fetchProject, updateProject } from '@/store/slices/projects';
import { Milestone } from '@/types';
import { BRAND_PURPLE } from '@/constants/authTheme';
import { useDashboardTheme } from '@/constants/dashboardTheme';
import { isValidEmail } from '@/utils/validators';
import { formatLong } from '@/utils/format';
import { DateField } from '@/components/shared/DateField';
import { ThemedStatusBar } from '@/components/shared/ThemedStatusBar';
import { BottomGlow } from '@/components/splash/BottomGlow';
import MilestoneModal from './MilestoneModal';

const NAME_MAX = 100;
const DESC_MAX = 500;

const todayIso = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};

const formatSize = (bytes: number) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const EditProject = ({ projectId }: { projectId: string }) => {
  const dispatch = useAppDispatch();
  const theme = useDashboardTheme();
  const insets = useSafeAreaInsets();
  const light = theme.scheme === 'light';
  const { model, project } = useAppSelector((s) => s.project);
  const { pending: saving } = useAppSelector((s) => s.asyncActions.updateProject);

  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed' | 'denied'>('loading');
  const [attempted, setAttempted] = useState(false);
  const [milestoneOpen, setMilestoneOpen] = useState(false);
  const [picking, setPicking] = useState(false);

  // Load the latest copy of the project and put it in the form
  const load = async () => {
    setPhase('loading');
    const ok = await dispatch(fetchProject(projectId) as any);
    const fresh = store.getState().project.project;
    if (!ok || !fresh || fresh.id !== projectId) return setPhase('failed');
    if (fresh.permissions && fresh.permissions.can_edit === false) return setPhase('denied');
    dispatch(setProjectModel(fresh));
    setPhase('ready');
  };

  useEffect(() => { load(); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const m: any = model;
  const description: string = m.description ?? '';
  const update = (patch: Record<string, any>) => dispatch(updateProjectModel(patch as any));

  const nameOk = (model.name ?? '').trim().length > 0;
  const clientNameOk = (model.client_name ?? '').trim().length > 0;
  const emailOk = isValidEmail(model.client_email ?? '');
  const datesOk = !!model.start_date && !!model.end_date && model.end_date >= model.start_date;
  const valid = nameOk && clientNameOk && emailOk && datesOk;
  const canAddMilestones = !!model.start_date && !!model.end_date;

  // A start date already in the past can stay; it just cannot move earlier than it is now
  const today = todayIso();
  const original = project?.start_date;
  const startMin = original && original < today ? original : today;

  const save = async () => {
    setAttempted(true);
    if (!valid) return;
    const ok = await dispatch(updateProject(projectId) as any);
    if (ok) router.back();
  };

  const cancel = () => {
    if (!project || isEqual(model, project)) return router.back();
    Alert.alert('Discard changes?', 'Your edits to this project will be lost.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => router.back() },
    ]);
  };

  const addMilestone = () => {
    if (!canAddMilestones) {
      Alert.alert('Dates required', 'Set the start and completion dates first.');
      return;
    }
    dispatch(resetMilestoneModel());
    setMilestoneOpen(true);
  };

  const removeMilestone = (ms: Milestone) =>
    Alert.alert('Delete milestone?', `“${ms.name}” will be removed from this project.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: () => update({ milestones: model.milestones.filter((x) => x.id !== ms.id) }),
      },
    ]);

  const pickFiles = async () => {
    setPicking(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
      if (result.canceled || !result.assets?.length) return;
      const added = result.assets.map((a) => ({
        id: Math.random().toString(36).slice(2),
        name: a.name,
        url: a.uri,
        mime_type: a.mimeType ?? 'application/octet-stream',
        size: a.size ?? 0,
        created_at: new Date().toISOString(),
        status: 'pending' as const,
      }));
      dispatch(setModelFiles([...(model.files ?? []), ...added]));
    } finally {
      setPicking(false);
    }
  };

  const removeFile = (id: string) => dispatch(setModelFiles((model.files ?? []).filter((f) => f.id !== id)));

  // ── Shared look (same values as the Create Project wizard) ──
  const border = light ? '#DFDFDF' : theme.fieldBorder;
  const fieldBg = light ? '#FFFFFF' : theme.field;
  const accentText = light ? BRAND_PURPLE : theme.tabBar.active;
  const label = (text: string, opts: { required?: boolean; optional?: boolean; count?: number } = {}) => (
    <Text style={[styles.label, { color: theme.text }]}>
      {text}
      {opts.count !== undefined && <Text style={{ color: theme.muted, fontWeight: '400' }}> ({opts.count})</Text>}
      {opts.required && <Text style={{ color: '#E33629' }}> *</Text>}
      {opts.optional && <Text style={{ color: theme.muted, fontWeight: '400' }}> (optional)</Text>}
    </Text>
  );
  const err = (show: boolean, text: string) => (show ? <Text style={styles.err}>{text}</Text> : null);
  const fieldStyle = (invalid: boolean) => [
    styles.field, { backgroundColor: fieldBg, borderColor: invalid ? '#EF4444' : border },
  ];

  // ── Loading / error states ──
  if (phase !== 'ready') {
    return (
      <View style={{ flex: 1, backgroundColor: theme.background }}>
        <ThemedStatusBar style={theme.statusBar} />
        {theme.glow && <BottomGlow color={BRAND_PURPLE} opacity={0.22} />}
        <View style={[styles.header, { paddingTop: insets.top + 28, paddingHorizontal: 16 }]}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </TouchableOpacity>
          <Text style={[styles.title, { color: theme.text }]}>Edit Project</Text>
        </View>
        <View style={styles.center}>
          {phase === 'loading' ? (
            <ActivityIndicator size="large" color={BRAND_PURPLE} />
          ) : (
            <>
              <Text style={{ color: theme.text, fontSize: 16, fontWeight: '600', textAlign: 'center' }}>
                {phase === 'denied' ? 'You can’t edit this project' : 'Could not load this project'}
              </Text>
              <Text style={{ color: theme.muted, fontSize: 13, marginTop: 6, textAlign: 'center' }}>
                {phase === 'denied'
                  ? 'Only the owner and admins can change a project’s details.'
                  : 'Check your connection and try again.'}
              </Text>
              {phase === 'failed' && (
                <TouchableOpacity onPress={load} style={[styles.btn, styles.btnOutline, { borderColor: BRAND_PURPLE, marginTop: 18, flex: 0, paddingHorizontal: 28 }]}>
                  <Text style={[styles.btnText, { color: accentText }]}>Try again</Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <ThemedStatusBar style={theme.statusBar} />
      {theme.glow && <BottomGlow color={BRAND_PURPLE} opacity={0.22} />}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 28 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <TouchableOpacity onPress={cancel} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel="Go back">
              <Ionicons name="arrow-back" size={22} color={theme.text} />
            </TouchableOpacity>
            <Text style={[styles.title, { color: theme.text }]}>Edit Project</Text>
          </View>
          <Text style={[styles.subtitle, { color: theme.text }]}>Update your project details.</Text>

          {/* Project name */}
          <View style={styles.firstGap}>{label('Project Name', { required: true })}</View>
          <View style={fieldStyle(attempted && !nameOk)}>
            <Ionicons name="briefcase-outline" size={17} color={theme.text} />
            <TextInput
              value={model.name}
              onChangeText={(v) => update({ name: v.slice(0, NAME_MAX) })}
              placeholder="e.g. Brand Identity Design"
              placeholderTextColor={theme.placeholder}
              style={[styles.input, { color: theme.text }]}
              maxLength={NAME_MAX}
            />
          </View>
          <Text style={[styles.counter, { color: theme.muted }]}>{(model.name ?? '').length}/{NAME_MAX}</Text>
          {err(attempted && !nameOk, 'Enter a project name')}

          {/* Client */}
          <View style={styles.gap}>{label('Client Name', { required: true })}</View>
          <View style={fieldStyle(attempted && !clientNameOk)}>
            <Ionicons name="person-outline" size={17} color={theme.text} />
            <TextInput
              value={model.client_name}
              onChangeText={(v) => update({ client_name: v })}
              placeholder="John Doe"
              placeholderTextColor={theme.placeholder}
              style={[styles.input, { color: theme.text }]}
              autoCapitalize="words"
            />
          </View>
          {err(attempted && !clientNameOk, 'Enter the client’s name')}

          <View style={styles.gap}>{label('Client Email', { required: true })}</View>
          <View style={fieldStyle(attempted && !emailOk)}>
            <Ionicons name="mail-outline" size={17} color={theme.text} />
            <TextInput
              value={model.client_email}
              onChangeText={(v) => update({ client_email: v })}
              placeholder="client@email.com"
              placeholderTextColor={theme.placeholder}
              style={[styles.input, { color: theme.text }]}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>
          {err(attempted && !emailOk, 'Enter a valid email address')}

          {/* Dates */}
          <View style={styles.gap}>{label('Start date', { required: true })}</View>
          <DateField
            value={model.start_date}
            onChange={(iso) => {
              update({ start_date: iso });
              if (model.end_date && model.end_date < iso) update({ end_date: undefined });
            }}
            minDate={startMin}
            placeholder="Select start date"
            invalid={attempted && !model.start_date}
          />

          <View style={styles.gap}>{label('Expected completion date', { required: true })}</View>
          <DateField
            value={model.end_date}
            onChange={(iso) => update({ end_date: iso })}
            minDate={model.start_date || startMin}
            placeholder="Select completion date"
            invalid={attempted && !datesOk}
          />
          {err(attempted && !!model.start_date && !!model.end_date && !datesOk, 'Completion date must be after the start date')}

          {/* Description */}
          <View style={styles.gap}>{label('Project description', { optional: true })}</View>
          <View style={[styles.field, styles.descField, { backgroundColor: fieldBg, borderColor: border }]}>
            <Ionicons name="reorder-three-outline" size={18} color={theme.text} style={{ marginTop: 2 }} />
            <TextInput
              value={description}
              onChangeText={(v) => update({ description: v.slice(0, DESC_MAX) })}
              placeholder="Briefly describe the project..."
              placeholderTextColor={theme.placeholder}
              style={[styles.input, { color: theme.text, textAlignVertical: 'top', minHeight: 56 }]}
              multiline
              maxLength={DESC_MAX}
            />
          </View>
          <Text style={[styles.counter, { color: theme.muted, textAlign: 'right' }]}>{description.length}/{DESC_MAX}</Text>

          {/* Milestones */}
          <View style={styles.gap}>{label('Milestones', { count: model.milestones?.length ?? 0 })}</View>
          <TouchableOpacity
            onPress={addMilestone}
            activeOpacity={0.8}
            style={[styles.addDashed, { borderColor: BRAND_PURPLE, opacity: canAddMilestones ? 1 : 0.55 }]}
            accessibilityLabel="Add milestone"
          >
            <Ionicons name="add-circle-outline" size={18} color={accentText} />
            <Text style={{ color: accentText, fontWeight: '600', fontSize: 13 }}>Add milestone</Text>
          </TouchableOpacity>
          {!canAddMilestones && (
            <Text style={[styles.hint, { color: theme.muted }]}>Set the project dates to unlock milestones.</Text>
          )}
          {(model.milestones ?? []).map((ms: Milestone) => (
            <View key={ms.id} style={[styles.row, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
              <Ionicons
                name={ms.is_completed ? 'checkmark-circle' : 'flag-outline'}
                size={18}
                color={ms.is_completed ? theme.palette.mint.icon : theme.accent}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.text, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>{ms.name}</Text>
                {!!ms.start_date && (
                  <Text style={{ color: theme.muted, fontSize: 10.5, marginTop: 2 }}>
                    {formatLong(ms.start_date)} → {formatLong(ms.end_date) || '?'}
                    {ms.subtasks?.length ? `  ·  ${ms.subtasks.length} subtask${ms.subtasks.length === 1 ? '' : 's'}` : ''}
                  </Text>
                )}
              </View>
              <TouchableOpacity
                onPress={() => { dispatch(updateMilestoneModel({ ...ms })); setMilestoneOpen(true); }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel={`Edit ${ms.name}`}
              >
                <Ionicons name="pencil-outline" size={17} color={theme.accent} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => removeMilestone(ms)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={`Delete ${ms.name}`}>
                <Ionicons name="trash-outline" size={17} color="#E33629" />
              </TouchableOpacity>
            </View>
          ))}

          {/* Project files */}
          <View style={styles.gap}>{label('Project Files')}</View>
          <TouchableOpacity
            onPress={pickFiles}
            disabled={picking}
            activeOpacity={0.8}
            style={[styles.dropZone, { borderColor: BRAND_PURPLE, backgroundColor: fieldBg }]}
            accessibilityLabel="Upload project files"
          >
            {picking ? (
              <ActivityIndicator color={BRAND_PURPLE} />
            ) : (
              <Ionicons name="cloud-upload-outline" size={26} color={accentText} />
            )}
            <Text style={{ color: theme.text, fontSize: 13.5, fontWeight: '600' }}>Upload Project Files</Text>
            <Text style={{ color: theme.muted, fontSize: 11 }}>PDF, DOC, PNG, JPG and more</Text>
          </TouchableOpacity>
          {(model.files ?? []).map((f) => {
            const failed = f.status === 'failed';
            const done = f.status === 'uploaded';
            return (
              <View key={f.id} style={[styles.row, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
                <Ionicons
                  name={done ? 'checkmark-circle' : failed ? 'close-circle' : 'document-outline'}
                  size={18}
                  color={done ? theme.palette.mint.icon : failed ? '#E33629' : theme.accent}
                />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.text, fontSize: 13, fontWeight: '500' }} numberOfLines={1}>{f.name}</Text>
                  {!!formatSize(f.size) && <Text style={{ color: theme.muted, fontSize: 10.5, marginTop: 2 }}>{formatSize(f.size)}</Text>}
                </View>
                <Text style={{ color: failed ? '#E33629' : theme.muted, fontSize: 11, textTransform: 'capitalize' }}>{f.status}</Text>
                <TouchableOpacity onPress={() => removeFile(f.id)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={`Remove ${f.name}`}>
                  <Ionicons name="close" size={18} color={theme.muted} />
                </TouchableOpacity>
              </View>
            );
          })}

          {/* Actions */}
          <View style={styles.buttons}>
            <TouchableOpacity onPress={cancel} activeOpacity={0.8} style={[styles.btn, styles.btnOutline, { borderColor: BRAND_PURPLE }]}>
              <Text style={[styles.btnText, { color: accentText }]}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={save}
              disabled={saving}
              activeOpacity={0.85}
              style={[styles.btn, { backgroundColor: BRAND_PURPLE, opacity: saving ? 0.7 : 1 }]}
            >
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={[styles.btnText, { color: '#FFFFFF' }]}>Save Changes</Text>}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <MilestoneModal visible={milestoneOpen} onClose={() => setMilestoneOpen(false)} savedProjectId={projectId} />
    </View>
  );
};

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, marginLeft: 8 },
  title: { fontSize: 22, fontWeight: '700' },
  subtitle: { fontSize: 10, marginLeft: 44, marginTop: 6, maxWidth: 220 },
  label: { fontSize: 12.5, fontWeight: '600', marginBottom: 8 },
  firstGap: { marginTop: 24 },
  gap: { marginTop: 16 },
  field: {
    height: 42, borderRadius: 10, borderWidth: 1, flexDirection: 'row', alignItems: 'center',
    gap: 14, paddingHorizontal: 16,
  },
  descField: { height: undefined, minHeight: 72, alignItems: 'flex-start', paddingVertical: 12 },
  input: { flex: 1, fontSize: 12.5, paddingVertical: 0 },
  counter: { fontSize: 9.5, marginTop: 5 },
  err: { color: '#EF4444', fontSize: 11.5, marginTop: 6 },
  hint: { fontSize: 11, marginBottom: 10 },
  addDashed: {
    height: 44, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, borderWidth: 1, padding: 12, marginBottom: 10 },
  dropZone: {
    borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center',
    gap: 5, paddingVertical: 22, marginBottom: 12,
  },
  buttons: { flexDirection: 'row', gap: 12, marginTop: 28 },
  btn: { flex: 1, height: 46, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  btnOutline: { borderWidth: 1.5 },
  btnText: { fontSize: 15, fontWeight: '600' },
});
