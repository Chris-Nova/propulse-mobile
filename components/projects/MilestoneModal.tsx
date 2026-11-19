import React, { useEffect } from 'react';
import {
  View, Text, TextInput, StyleSheet, TouchableOpacity, Switch as RNSwitch, ScrollView,
  Modal, Pressable, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { isEqual } from 'lodash';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import {
  updateMilestoneModel,
  resetMilestoneModel,
  updateProjectModel,
} from '@/store/reducers/project';
import { updateProject } from '@/store/slices/projects';
import { fetchTeamMembers } from '@/store/slices/teams';
import { showFeedback } from '@/store/reducers/feedback';
import { BRAND_PURPLE } from '@/constants/authTheme';
import { useDashboardTheme } from '@/constants/dashboardTheme';
import { DateField } from '@/components/shared/DateField';
import { SelectField } from '@/components/shared/SelectField';
import { Milestone, Subtask } from '@/types';

const randomId = () => Math.random().toString(36).substring(2, 10);

interface MilestoneModalProps {
  visible: boolean;
  onClose: () => void;
  /** Pass projectId when editing an already-saved project (not just the local model) */
  savedProjectId?: string;
}

const MilestoneModal: React.FC<MilestoneModalProps> = ({
  visible,
  onClose,
  savedProjectId,
}) => {
  const dispatch = useAppDispatch();
  const theme = useDashboardTheme();
  const insets = useSafeAreaInsets();
  const light = theme.scheme === 'light';
  const { milestoneModel, model, project } = useAppSelector((s) => s.project);
  const { members } = useAppSelector((s) => s.team);

  const projectData = savedProjectId ? project : model;
  const existingMilestones = projectData?.milestones ?? [];
  const milestoneIndex = model.milestones.findIndex((m) => m.id === milestoneModel.id);
  const isEditing = milestoneIndex >= 0;

  const collaborators = members
    .filter((m) => m.role === 'collaborator')
    .map((m) => ({ label: m.user_name, value: m.user_id, sub: m.user_email }));

  const disabled =
    !milestoneModel.name || !milestoneModel.start_date || !milestoneModel.end_date;

  useEffect(() => {
    if (visible) dispatch(fetchTeamMembers() as any);
  }, [visible]);

  const update = (key: keyof Milestone, val: any) => {
    dispatch(updateMilestoneModel({ [key]: val }));
  };

  const addSubtask = () => {
    const subtask: Subtask = {
      id: milestoneModel.subtasks.length,
      status: 'pending',
      title: '',
      created_at: new Date().toISOString(),
    };
    dispatch(updateMilestoneModel({ subtasks: [...milestoneModel.subtasks, subtask] }));
  };

  const updateSubtask = (idx: number, title: string) => {
    const subtasks = milestoneModel.subtasks.map((s, i) =>
      i === idx ? { ...s, title } : s
    );
    dispatch(updateMilestoneModel({ subtasks }));
  };

  const removeSubtask = (idx: number) => {
    const subtasks = milestoneModel.subtasks.filter((_, i) => i !== idx);
    dispatch(updateMilestoneModel({ subtasks }));
  };

  // ── Assignment (same rules as the web's milestone modal) ──
  const assignedName = (userId?: string) => collaborators.find((c) => c.value === userId)?.label;

  // The server creates the assignee's project membership itself, but on save it also removes every
  // member that is missing from the `members` list we send, so the person has to be in that list.
  const addMemberToProject = (userId: string) => {
    const current = model.members ?? [];
    if (current.some((m) => m.user_id === userId)) return;
    const member = members.find((m) => m.user_id === userId);
    if (!member) return;
    dispatch(updateProjectModel({ members: [...current, member] }));
  };

  // Assigning the milestone gives every subtask to that person, so individual assignments are cleared
  const assignMilestone = (userId: string) => {
    if (!userId) {
      dispatch(updateMilestoneModel({ assigned_to: '', assigned_at: '' }));
      return;
    }
    dispatch(updateMilestoneModel({
      assigned_to: userId,
      assigned_at: new Date().toISOString(),
      subtasks: milestoneModel.subtasks.map((s) => ({ ...s, assigned_to: '', assigned_at: '' })),
    }));
    addMemberToProject(userId);
  };

  const assignSubtask = (idx: number, userId: string) => {
    const subtasks = milestoneModel.subtasks.map((s, i) =>
      i === idx ? { ...s, assigned_to: userId, assigned_at: userId ? new Date().toISOString() : '' } : s
    );
    dispatch(updateMilestoneModel({ subtasks }));
    if (userId) addMemberToProject(userId);
  };

  const saveMilestone = async (andExit = false) => {
    const dupe = existingMilestones.find(
      ({ name, id }) =>
        name.toLowerCase() === milestoneModel.name.toLowerCase() &&
        !isEqual(id, milestoneModel.id)
    );

    if (dupe) {
      dispatch(
        showFeedback({
          message: 'A milestone with the same name already exists.',
          feedbackType: 'notification',
          type: 'error',
        })
      );
      return;
    }

    const milestones = [...model.milestones];
    const milestone = { ...milestoneModel };

    if (isEditing) {
      milestones[milestoneIndex] = milestone;
    } else {
      milestone.id = randomId();
      milestone.created_at = new Date().toISOString();
      milestones.push(milestone);
    }

    dispatch(updateProjectModel({ milestones }));

    // If editing a saved project, persist immediately
    if (savedProjectId && project) {
      const updated = { ...project, milestones };
      await dispatch(updateProject(savedProjectId) as any);
    }

    dispatch(
      showFeedback({
        message: `Milestone ${isEditing ? 'updated' : 'added'} successfully!`,
        feedbackType: 'notification',
        type: 'success',
      })
    );

    if (isEditing || andExit) {
      dispatch(resetMilestoneModel());
      onClose();
    } else {
      dispatch(resetMilestoneModel());
    }
  };

  const close = () => {
    dispatch(resetMilestoneModel());
    onClose();
  };

  const border = light ? '#DFDFDF' : theme.fieldBorder;
  const fieldBg = light ? '#FFFFFF' : theme.field;
  const accentText = light ? BRAND_PURPLE : theme.tabBar.active;
  const label = (text: string, required = false, optional = false) => (
    <Text style={[styles.label, { color: theme.text }]}>
      {text}
      {required && <Text style={{ color: '#E33629' }}> *</Text>}
      {optional && <Text style={{ color: theme.muted, fontWeight: '400' }}> (optional)</Text>}
    </Text>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <View style={styles.backdrop}>
        <Pressable style={{ flex: 1 }} onPress={close} accessibilityLabel="Close" />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.sheet, { backgroundColor: theme.sheet, borderColor: theme.cardBorder }]}>
            <View style={[styles.handle, { backgroundColor: theme.divider }]} />
            <View style={[styles.sheetHeader, { borderBottomColor: theme.divider }]}>
              <Text style={{ color: theme.text, fontSize: 17, fontWeight: '700' }}>
                {isEditing ? 'Edit' : 'Add'} Milestone
              </Text>
              <TouchableOpacity onPress={close} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel="Close">
                <Ionicons name="close" size={22} color={theme.text} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ flexGrow: 0 }}
              contentContainerStyle={styles.body}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {label('Milestone Name', true)}
              <View style={[styles.field, { backgroundColor: fieldBg, borderColor: border }]}>
                <Ionicons name="flag-outline" size={17} color={theme.text} />
                <TextInput
                  value={milestoneModel.name}
                  onChangeText={(v) => update('name', v)}
                  placeholder="e.g. Foundation Work"
                  placeholderTextColor={theme.placeholder}
                  style={[styles.input, { color: theme.text }]}
                  autoFocus={!isEditing}
                />
              </View>

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  {label('Start Date', true)}
                  <DateField
                    value={milestoneModel.start_date}
                    onChange={(v) => update('start_date', v)}
                    minDate={projectData?.start_date}
                    maxDate={projectData?.end_date}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  {label('End Date', true)}
                  <DateField
                    value={milestoneModel.end_date}
                    onChange={(v) => update('end_date', v)}
                    minDate={milestoneModel.start_date ?? projectData?.start_date}
                    maxDate={projectData?.end_date}
                  />
                </View>
              </View>

              {collaborators.length > 0 && (
                <View style={styles.gap}>
                  <Text style={[styles.label, { color: theme.text }]}>
                    Assign milestone
                    <Text style={{ color: theme.muted, fontWeight: '400' }}> (all subtasks) (optional)</Text>
                  </Text>
                  <SelectField
                    icon="person-outline"
                    placeholder="Select collaborator"
                    title="Assign milestone"
                    value={milestoneModel.assigned_to}
                    options={[{ label: 'Unassigned', value: '' }, ...collaborators]}
                    onSelect={assignMilestone}
                  />
                </View>
              )}

              {/* Subtasks */}
              <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
                <View style={styles.cardHeader}>
                  <Text style={{ color: theme.text, fontSize: 14, fontWeight: '600' }}>Subtasks</Text>
                  <TouchableOpacity onPress={addSubtask} style={styles.addSubtask} accessibilityLabel="Add subtask">
                    <Ionicons name="add-circle-outline" size={19} color={accentText} />
                    <Text style={{ color: accentText, fontSize: 13, fontWeight: '600' }}>Add</Text>
                  </TouchableOpacity>
                </View>

                {!!milestoneModel.assigned_to && milestoneModel.subtasks.length > 0 && (
                  <Text style={{ color: theme.muted, fontSize: 11.5, lineHeight: 16 }}>
                    All subtasks go to {assignedName(milestoneModel.assigned_to) ?? 'the assigned collaborator'}. Clear the
                    milestone’s assignee to assign subtasks one by one.
                  </Text>
                )}

                {milestoneModel.subtasks.map((subtask, idx) => (
                  <View key={idx} style={styles.subtaskBlock}>
                    <View style={styles.subtaskRow}>
                      <View style={[styles.field, { flex: 1, backgroundColor: fieldBg, borderColor: border }]}>
                        <Ionicons name="checkmark-circle-outline" size={17} color={theme.text} />
                        <TextInput
                          value={subtask.title}
                          onChangeText={(v) => updateSubtask(idx, v)}
                          placeholder={`Subtask ${idx + 1}`}
                          placeholderTextColor={theme.placeholder}
                          style={[styles.input, { color: theme.text }]}
                          autoFocus={idx === milestoneModel.subtasks.length - 1 && !subtask.title}
                        />
                      </View>
                      <TouchableOpacity
                        onPress={() => removeSubtask(idx)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityLabel={`Remove subtask ${idx + 1}`}
                      >
                        <Ionicons name="close-circle" size={22} color="#E33629" />
                      </TouchableOpacity>
                    </View>
                    {collaborators.length > 0 && !milestoneModel.assigned_to && (
                      <View style={styles.assignRow}>
                        <SelectField
                          icon="person-add-outline"
                          placeholder="Assign subtask"
                          title="Assign subtask"
                          value={subtask.assigned_to}
                          options={[{ label: 'Unassigned', value: '' }, ...collaborators]}
                          onSelect={(v) => assignSubtask(idx, v)}
                        />
                      </View>
                    )}
                  </View>
                ))}

                {milestoneModel.subtasks.length === 0 && (
                  <Text style={{ color: theme.muted, fontSize: 12, textAlign: 'center', paddingVertical: 10 }}>
                    No subtasks yet — tap Add to create one.
                  </Text>
                )}
              </View>

              {/* Enable Client Feedback */}
              <View style={[styles.card, styles.switchRow, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.text, fontSize: 14, fontWeight: '600' }}>Enable Client Feedback</Text>
                  <Text style={{ color: theme.muted, fontSize: 11, marginTop: 2 }}>Allow client to review this milestone</Text>
                </View>
                <RNSwitch
                  value={milestoneModel.enable_feedback}
                  onValueChange={(v) => update('enable_feedback', v)}
                  trackColor={{ true: BRAND_PURPLE, false: theme.divider }}
                  thumbColor="#FFFFFF"
                />
              </View>
            </ScrollView>

            <View style={[styles.footer, { borderTopColor: theme.divider, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
              <TouchableOpacity
                onPress={() => saveMilestone(true)}
                disabled={disabled}
                activeOpacity={0.85}
                style={[styles.btn, { backgroundColor: BRAND_PURPLE, opacity: disabled ? 0.55 : 1 }]}
              >
                <Text style={[styles.btnText, { color: '#FFFFFF' }]}>Save &amp; Exit</Text>
              </TouchableOpacity>
              {!isEditing && (
                <TouchableOpacity
                  onPress={() => saveMilestone(false)}
                  disabled={disabled}
                  activeOpacity={0.8}
                  style={[styles.btn, styles.btnOutline, { borderColor: BRAND_PURPLE, opacity: disabled ? 0.55 : 1 }]}
                >
                  <Text style={[styles.btnText, { color: accentText }]}>Save &amp; Add Another</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: StyleSheet.hairlineWidth,
    maxHeight: '92%',
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginTop: 10 },
  sheetHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingTop: 14, paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  body: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 14 },
  label: { fontSize: 12.5, fontWeight: '600', marginBottom: 8 },
  gap: { marginTop: 16 },
  twoCol: { flexDirection: 'row', gap: 12, marginTop: 16 },
  field: {
    height: 42, borderRadius: 10, borderWidth: 1, flexDirection: 'row', alignItems: 'center',
    gap: 14, paddingHorizontal: 16,
  },
  input: { flex: 1, fontSize: 12.5, paddingVertical: 0 },
  card: { borderRadius: 12, borderWidth: 1, padding: 14, marginTop: 16, gap: 10 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  addSubtask: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  subtaskBlock: { gap: 8 },
  subtaskRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  assignRow: { marginRight: 30 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  footer: { paddingHorizontal: 20, paddingTop: 14, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  btn: { height: 46, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  btnOutline: { borderWidth: 1.5 },
  btnText: { fontSize: 15, fontWeight: '600' },
});

export default MilestoneModal;
