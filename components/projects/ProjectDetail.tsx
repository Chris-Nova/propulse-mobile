import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, RefreshControl, StyleSheet, Switch, Linking, Alert,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { fetchProject, updateProjectSubtask } from '@/store/slices/projects';
import { getProjectDocuments, downloadDocument } from '@/store/slices/documents';
import { Milestone, Subtask, TeamMember, Document, Project } from '@/types';
import { StatusKey, useDashboardTheme, DashboardTheme } from '@/constants/dashboardTheme';
import { BRAND_PURPLE } from '@/constants/authTheme';
import { formatDay, initialOf } from '@/utils/format';
import { ThemedStatusBar } from '@/components/shared/ThemedStatusBar';
import { BottomGlow } from '@/components/splash/BottomGlow';
import { AppHeader } from '@/components/shared/AppHeader';
import { GradientAvatar } from '@/components/shared/GradientAvatar';
import { ActionSheet, SheetAction } from '@/components/settings/ActionSheet';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "2026-09-12" -> "Sep 12, 2026" (read straight from the text so a time zone cannot shift the day)
const fmtDate = (value?: string | null) => {
  const m = value?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : '';
};
const cap = (s?: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

const MILESTONES_COLLAPSED = 2;
const PEEK = 3; // rows shown in Teams and Documents before "View all"

const milestoneStatus = (m: Milestone): StatusKey =>
  m.is_completed || (m.progress ?? 0) >= 100 ? 'completed' : (m.progress ?? 0) > 0 ? 'incomplete' : 'pending';

const extensionOf = (d: Document) => {
  const m = d.document_name?.match(/\.([A-Za-z0-9]{1,5})$/);
  if (m) return m[1].toUpperCase();
  const t = (d.type ?? '').toUpperCase();
  return t && t.length <= 5 ? t : 'FILE';
};

// ─── Small pieces ──────────────────────────────────────────

const Pill = ({ label, bg, fg }: { label: string; bg: string; fg: string }) => (
  <View style={[styles.pill, { backgroundColor: bg }]}>
    <Text style={{ color: fg, fontSize: 10, fontWeight: '600' }}>{label}</Text>
  </View>
);

const Donut = ({
  value, color, track, textColor, size = 78, stroke = 9,
}: { value: number; color: string; track: string; textColor: string; size?: number; stroke?: number }) => {
  const pct = Math.max(0, Math.min(100, value || 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        {pct > 0 && (
          <Circle
            cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none"
            strokeDasharray={`${(c * pct) / 100} ${c}`} strokeLinecap="round"
            rotation={-90} origin={`${size / 2}, ${size / 2}`}
          />
        )}
      </Svg>
      <Text style={{ color: textColor, fontSize: 16, fontWeight: '700' }}>{Math.round(pct)}%</Text>
    </View>
  );
};

const Bar = ({ value, fill, track, height = 6 }: { value: number; fill: string; track: string; height?: number }) => (
  <View style={{ height, borderRadius: height / 2, backgroundColor: track, overflow: 'hidden' }}>
    <View style={{ width: `${Math.max(0, Math.min(100, value || 0))}%`, height, backgroundColor: fill, borderRadius: height / 2 }} />
  </View>
);

const Detail = ({
  icon, label, value, theme, light,
}: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; theme: DashboardTheme; light: boolean }) => (
  <View style={styles.detail}>
    <View style={[styles.detailIcon, { backgroundColor: light ? '#E3DFF5' : 'rgba(255,255,255,0.08)' }]}>
      <Ionicons name={icon} size={15} color={BRAND_PURPLE} />
    </View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ color: theme.muted, fontSize: 10.5 }}>{label}</Text>
      <Text style={{ color: theme.text, fontSize: 12.5, fontWeight: '600', marginTop: 1 }} numberOfLines={2}>{value}</Text>
    </View>
  </View>
);

const SectionTitle = ({
  title, onViewAll, viewAllLabel = 'View all', theme,
}: { title: string; onViewAll?: () => void; viewAllLabel?: string; theme: DashboardTheme }) => (
  <View style={styles.sectionRow}>
    <Text style={[styles.sectionTitle, { color: theme.text }]}>{title}</Text>
    {onViewAll && (
      <TouchableOpacity onPress={onViewAll} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={styles.viewAll}>
        <Text style={{ color: BRAND_PURPLE, fontSize: 14, fontWeight: '600' }}>{viewAllLabel}</Text>
        <Ionicons name="chevron-forward" size={15} color={BRAND_PURPLE} />
      </TouchableOpacity>
    )}
  </View>
);

// ─── Milestones ────────────────────────────────────────────

const SubtaskRow = ({
  subtask, assignee, canToggle, busy, onToggle, theme,
}: {
  subtask: Subtask; assignee?: string; canToggle: boolean; busy: boolean;
  onToggle: (subtask: Subtask) => void; theme: DashboardTheme;
}) => {
  const done = subtask.status === 'completed';
  const st = theme.status[done ? 'completed' : 'pending'];
  return (
    <View style={[styles.subtaskRow, { borderTopColor: theme.divider }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: theme.text, fontSize: 13.5 }} numberOfLines={3}>{subtask.title}</Text>
        {!!assignee && <Text style={{ color: theme.muted, fontSize: 11, marginTop: 2 }} numberOfLines={1}>{assignee}</Text>}
      </View>
      {canToggle ? (
        <View style={styles.switchWrap}>
          <Text style={{ color: done ? st.fg : theme.muted, fontSize: 10.5, fontWeight: '600' }}>{done ? 'Completed' : 'Pending'}</Text>
          <Switch
            value={done}
            onValueChange={() => onToggle(subtask)}
            disabled={busy}
            trackColor={{ false: theme.divider, true: BRAND_PURPLE }}
            thumbColor="#FFFFFF"
            accessibilityLabel={`Mark ${subtask.title} as ${done ? 'pending' : 'completed'}`}
          />
        </View>
      ) : (
        <Pill label={cap(subtask.status)} bg={st.bg} fg={st.fg} />
      )}
    </View>
  );
};

const MilestoneTile = ({
  index, milestone, members, canToggle, canSeeAdminInfo, busy, onToggle, theme,
}: {
  index: number; milestone: Milestone; members: TeamMember[]; canToggle: boolean; canSeeAdminInfo: boolean;
  busy: boolean; onToggle: (milestoneId: string, subtask: Subtask) => void; theme: DashboardTheme;
}) => {
  const [open, setOpen] = useState(false);
  const status = milestoneStatus(milestone);
  const st = theme.status[status];
  const progress = milestone.progress ?? 0;
  const nameOf = (userId?: string) => (userId ? members.find((m) => m.user_id === userId)?.user_name : undefined);
  const milestoneAssignee = nameOf(milestone.assigned_to);
  const dates = [fmtDate(milestone.start_date), fmtDate(milestone.end_date)].filter(Boolean).join('  →  ');

  return (
    <View style={[styles.tile, { backgroundColor: theme.card, borderColor: theme.cardBorder }, theme.shadow && styles.shadow]}>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${milestone.name}, ${progress} percent`}
      >
        <View style={styles.msHeader}>
          <View style={[styles.msNumber, { backgroundColor: status === 'completed' ? theme.palette.mint.bg : theme.palette.lavender.bg }]}>
            <Text style={{ color: status === 'completed' ? theme.palette.mint.icon : BRAND_PURPLE, fontWeight: '700', fontSize: 14 }}>{index + 1}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.text, fontSize: 14.5, fontWeight: '600' }} numberOfLines={2}>{milestone.name}</Text>
            {!!dates && <Text style={{ color: theme.muted, fontSize: 11, marginTop: 2 }} numberOfLines={1}>{dates}</Text>}
          </View>
          <Pill label={st.label} bg={st.bg} fg={st.fg} />
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={theme.muted} />
        </View>
        <View style={styles.msProgress}>
          <View style={{ flex: 1 }}>
            <Bar value={progress} fill={status === 'completed' ? theme.palette.mint.icon : theme.palette.blue.icon} track={theme.divider} />
          </View>
          <Text style={{ color: theme.muted, fontSize: 11.5, fontWeight: '600', minWidth: 34, textAlign: 'right' }}>{Math.round(progress)}%</Text>
        </View>
      </TouchableOpacity>

      {open && (
        <View style={{ marginTop: 10 }}>
          {canSeeAdminInfo && (
            <View style={styles.metaRow}>
              <Text style={{ color: theme.muted, fontSize: 12 }}>
                Client feedback: <Text style={{ color: theme.text, fontWeight: '600' }}>{milestone.enable_feedback ? 'On' : 'Off'}</Text>
              </Text>
              {!!milestoneAssignee && (
                <Text style={{ color: theme.muted, fontSize: 12 }}>
                  Assigned to: <Text style={{ color: theme.text, fontWeight: '600' }}>{milestoneAssignee}</Text>
                </Text>
              )}
            </View>
          )}
          <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700', marginBottom: 2 }}>Subtasks</Text>
          {milestone.subtasks?.length ? (
            milestone.subtasks.map((subtask, i) => (
              <SubtaskRow
                key={String(subtask.id ?? i)}
                subtask={subtask}
                assignee={canSeeAdminInfo ? (nameOf(subtask.assigned_to) ?? milestoneAssignee) : undefined}
                canToggle={canToggle}
                busy={busy}
                onToggle={(s: Subtask) => onToggle(milestone.id, s)}
                theme={theme}
              />
            ))
          ) : (
            <Text style={{ color: theme.muted, fontSize: 12.5, paddingVertical: 8 }}>No subtasks on this milestone yet.</Text>
          )}
        </View>
      )}
    </View>
  );
};

// ─── Screen ────────────────────────────────────────────────

export const ProjectDetail = () => {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const dispatch = useAppDispatch();
  const theme = useDashboardTheme();
  const light = theme.scheme === 'light';
  const { project: loaded } = useAppSelector((s) => s.project);
  const project: Project | undefined = loaded?.id === projectId ? loaded : undefined;

  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showAllMilestones, setShowAllMilestones] = useState(false);
  const [docs, setDocs] = useState<Document[] | null>(null);
  const [docsFailed, setDocsFailed] = useState(false);
  const [sheet, setSheet] = useState<{ title: string; subtitle?: string; actions: SheetAction[] } | null>(null);

  const loadDocs = useCallback(async () => {
    if (!projectId) return;
    const list = await getProjectDocuments(projectId);
    setDocsFailed(list === null);
    if (list) setDocs(list);
  }, [projectId]);

  const load = useCallback(async () => {
    if (!projectId) return;
    setFailed(false);
    const ok = await dispatch(fetchProject(projectId) as any);
    if (!ok) setFailed(true);
    loadDocs();
  }, [projectId, dispatch, loadDocs]);

  useEffect(() => { setDocs(null); load(); }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  // What this person may do comes from the server (project.permissions); with no answer, assume nothing
  const perms: Partial<NonNullable<Project['permissions']>> = project?.permissions ?? {};
  const canEdit = !!perms.can_edit;
  const canInvite = !!perms.can_send_invite;
  const canToggle = !!perms.can_update_subtasks;
  const canSeeClient = !!perms.can_view_client_details;
  const canSeeAdminInfo = canEdit; // owner and admins, as on the web

  const milestones = project?.milestones ?? [];
  const members = project?.members ?? [];
  const completedMilestones = milestones.filter((m) => m.is_completed || (m.progress ?? 0) >= 100).length;
  const milestonePct = milestones.length ? (completedMilestones / milestones.length) * 100 : 0;

  const toggleSubtask = async (milestoneId: string, subtask: Subtask) => {
    if (saving) return;
    setSaving(true);
    const done = subtask.status === 'completed';
    await dispatch(updateProjectSubtask({
      milestoneId,
      subtask: {
        ...subtask,
        status: done ? 'pending' : 'completed',
        completed_at: done ? subtask.completed_at : new Date().toISOString(),
      },
    }) as any);
    setSaving(false);
  };

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/(app)/projects' as any));

  // The owner opens members from their own contact list (needed to change roles or remove people).
  // Anyone else is not the owner of those contact records, so they get a read-only view through
  // the project instead; the contact route would answer "member not found" for them.
  const canOpenMember = (m: TeamMember) => (project?.is_owner ? !!m.central_team_id : !!m.id);
  const openMember = (m: TeamMember) => {
    if (!project || !canOpenMember(m)) return;
    if (project.is_owner) router.push(`/(app)/teams/members/${m.central_team_id}` as any);
    else router.push(`/(app)/teams/members/${m.id}?projectId=${project.id}` as any);
  };

  const memberActions = (m: TeamMember) =>
    setSheet({
      title: m.user_name,
      subtitle: m.user_email,
      actions: [
        { label: 'View member', icon: 'person-outline', disabled: !canOpenMember(m), onPress: () => openMember(m) },
        { label: 'Send email', icon: 'mail-outline', onPress: () => Linking.openURL(`mailto:${m.user_email}`).catch(() => {}) },
      ],
    });

  const docActions = (d: Document) =>
    setSheet({
      title: d.document_name,
      subtitle: extensionOf(d),
      actions: [
        {
          label: 'Open', icon: 'open-outline',
          onPress: () => Linking.openURL(d.file_url).catch(() => Alert.alert('Error', 'Unable to open this file.')),
        },
        {
          label: 'Download', icon: 'download-outline',
          onPress: async () => {
            const ok = await downloadDocument(d.file_url, d.document_name);
            if (!ok) Alert.alert('Error', 'Could not download file. Try opening it in your browser.');
          },
        },
      ],
    });

  const cardStyle = useMemo(
    () => [styles.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }, theme.shadow && styles.shadow],
    [theme]
  );

  // ── Loading / error ──
  if (!project) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.background }}>
        <ThemedStatusBar style={theme.statusBar} />
        {theme.glow && <BottomGlow color={BRAND_PURPLE} opacity={0.22} />}
        <View style={{ paddingHorizontal: 16 }}><AppHeader /></View>
        <View style={styles.center}>
          {failed ? (
            <>
              <Text style={{ color: theme.text, fontSize: 16, fontWeight: '600' }}>Could not load this project</Text>
              <Text style={{ color: theme.muted, fontSize: 13, marginTop: 6, textAlign: 'center' }}>
                Check your connection and try again.
              </Text>
              <TouchableOpacity onPress={load} style={[styles.retry, { borderColor: BRAND_PURPLE }]}>
                <Text style={{ color: BRAND_PURPLE, fontWeight: '600' }}>Try again</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={goBack} style={{ marginTop: 14 }}>
                <Text style={{ color: theme.muted }}>Back to projects</Text>
              </TouchableOpacity>
            </>
          ) : (
            <Text style={{ color: theme.muted }}>Loading project…</Text>
          )}
        </View>
      </View>
    );
  }

  const status = theme.status[(project.status as StatusKey)] ?? theme.status.pending;
  const headerBg = light ? '#F3F1FC' : 'rgba(115,75,169,0.16)';
  const headerBorder = light ? '#E9E4F8' : 'rgba(115,75,169,0.35)';
  const visibleMilestones = showAllMilestones ? milestones : milestones.slice(0, MILESTONES_COLLAPSED);
  const roleLabel = cap(project.user_role);
  const manager = (project.owner_name ?? '').trim() || project.owner_email || '';

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <ThemedStatusBar style={theme.statusBar} />
      {theme.glow && <BottomGlow color={BRAND_PURPLE} opacity={0.22} />}
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={BRAND_PURPLE} />}
      >
        <AppHeader />

        <TouchableOpacity onPress={goBack} style={styles.back} hitSlop={{ top: 8, bottom: 8, left: 8, right: 16 }} accessibilityLabel="Back to projects">
          <Ionicons name="chevron-back" size={18} color={theme.muted} />
          <Text style={{ color: theme.muted, fontSize: 13 }}>Projects</Text>
        </TouchableOpacity>

        {/* Header card */}
        <View style={[styles.card, { backgroundColor: headerBg, borderColor: headerBorder }]}>
          <View style={styles.headRow}>
            <View style={[styles.logoBox, { backgroundColor: light ? '#E3DFF5' : 'rgba(255,255,255,0.08)' }]}>
              <Ionicons name="folder-open-outline" size={26} color={BRAND_PURPLE} />
            </View>
            <View style={{ flex: 1 }}>
              {!!roleLabel && (
                <View style={[styles.rolePill, { backgroundColor: BRAND_PURPLE }]}>
                  <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '600' }}>{roleLabel}</Text>
                </View>
              )}
              <Text style={{ color: theme.text, fontSize: 17, fontWeight: '700' }} numberOfLines={2}>{project.name}</Text>
              <Text style={{ color: theme.muted, fontSize: 12, marginTop: 3 }} numberOfLines={3}>
                {project.description?.trim() || 'No description provided for this project.'}
              </Text>
            </View>
          </View>

          <View style={[styles.detailBox, { borderTopColor: headerBorder }]}>
            <View style={styles.detailRow}>
              <Detail icon="calendar-outline" label="Start date" value={fmtDate(project.start_date) || 'Not set'} theme={theme} light={light} />
              <Detail icon="flag-outline" label="End date" value={fmtDate(project.end_date) || 'Not set'} theme={theme} light={light} />
            </View>
            {/* The owner already knows it is theirs; everyone else sees who runs the project */}
            {!project.is_owner && !!manager && (
              <View style={styles.detailRow}>
                <Detail icon="person-outline" label="Project Manager" value={manager} theme={theme} light={light} />
              </View>
            )}
          </View>

          {(canEdit || canInvite) && (
            <View style={styles.headActions}>
              {canEdit && (
                <TouchableOpacity
                  onPress={() => router.push(`/(app)/projects/${project.id}/edit` as any)}
                  style={[styles.btnFilled, { backgroundColor: BRAND_PURPLE }]}
                  accessibilityLabel="Edit project"
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '600', fontSize: 13 }} numberOfLines={1} adjustsFontSizeToFit>Edit Project</Text>
                </TouchableOpacity>
              )}
              {canInvite && (
                <TouchableOpacity
                  onPress={() => router.push({ pathname: '/(app)/teams', params: { projectId: project.id } } as any)}
                  style={[styles.btnOutline, { borderColor: BRAND_PURPLE }]}
                  accessibilityLabel="Add team members"
                >
                  <Text style={{ color: BRAND_PURPLE, fontWeight: '600', fontSize: 13 }} numberOfLines={1} adjustsFontSizeToFit>Add Team Members</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        {/* Progress tiles */}
        <View style={styles.twoCol}>
          <View style={[cardStyle, { flex: 1, alignItems: 'center' }]}>
            <Text style={[styles.tileTitle, { color: theme.text }]}>Project Progress</Text>
            <View style={{ marginVertical: 10 }}>
              <Donut
                value={project.progress ?? 0}
                color={BRAND_PURPLE}
                track={light ? '#D4C7EA' : 'rgba(255,255,255,0.14)'}
                textColor={theme.text}
              />
            </View>
            <Pill label={status.label} bg={status.bg} fg={status.fg} />
          </View>
          <View style={[cardStyle, { flex: 1 }]}>
            <Text style={[styles.tileTitle, { color: theme.text }]}>Milestone Progress</Text>
            <View style={{ flex: 1, justifyContent: 'center' }}>
              <Bar value={milestonePct} fill={theme.palette.blue.icon} track={light ? '#E8E8EE' : 'rgba(255,255,255,0.14)'} height={8} />
              <Text style={{ color: theme.text, fontSize: 13, textAlign: 'center', marginTop: 12 }}>
                {completedMilestones} of {milestones.length}
              </Text>
              <Text style={{ color: theme.muted, fontSize: 12.5, textAlign: 'center' }}>Milestones</Text>
            </View>
          </View>
        </View>

        {/* Client details */}
        {canSeeClient && !!(project.client_name || project.client_email) && (
          <TouchableOpacity
            activeOpacity={0.8}
            disabled={!project.client_email}
            onPress={() => Linking.openURL(`mailto:${project.client_email}`).catch(() => {})}
            style={[cardStyle, styles.clientRow]}
            accessibilityLabel="Email client"
          >
            <View style={[styles.logoBox, { backgroundColor: light ? '#E3DFF5' : 'rgba(255,255,255,0.08)' }]}>
              <Text style={{ color: BRAND_PURPLE, fontWeight: '700', fontSize: 18 }}>{initialOf(project.client_name)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: theme.text, fontSize: 15, fontWeight: '600' }}>Client Details</Text>
              {!!project.client_name && <Text style={{ color: theme.text, fontSize: 12.5, marginTop: 3 }} numberOfLines={1}>{project.client_name}</Text>}
              {!!project.client_email && <Text style={{ color: theme.muted, fontSize: 11 }} numberOfLines={1}>{project.client_email}</Text>}
            </View>
            {!!project.client_email && <Ionicons name="chevron-forward" size={18} color={BRAND_PURPLE} />}
          </TouchableOpacity>
        )}

        {/* Milestones */}
        <SectionTitle
          title="Milestones"
          theme={theme}
          viewAllLabel={showAllMilestones ? 'Show less' : 'View all'}
          onViewAll={milestones.length > MILESTONES_COLLAPSED ? () => setShowAllMilestones((v) => !v) : undefined}
        />
        {milestones.length === 0 ? (
          <View style={cardStyle}>
            <Text style={{ color: theme.muted, fontSize: 13 }}>
              No milestones added yet. {canEdit ? 'Edit the project to add some.' : ''}
            </Text>
          </View>
        ) : (
          visibleMilestones.map((m, i) => (
            <MilestoneTile
              key={m.id ?? String(i)}
              index={i}
              milestone={m}
              members={members}
              canToggle={canToggle}
              canSeeAdminInfo={canSeeAdminInfo}
              busy={saving}
              onToggle={toggleSubtask}
              theme={theme}
            />
          ))
        )}

        {/* Teams */}
        <SectionTitle title="Teams" theme={theme} onViewAll={() => router.push('/(app)/teams' as any)} />
        <View style={[cardStyle, { padding: 0, overflow: 'hidden' }]}>
          <View style={[styles.tHead, { backgroundColor: light ? '#F1F3FC' : 'rgba(255,255,255,0.05)' }]}>
            <Text style={[styles.th, { color: theme.text, flex: 1.5 }]}>Name</Text>
            <Text style={[styles.th, { color: theme.text, flex: 1.1 }]}>Role</Text>
            <Text style={[styles.th, { color: theme.text, flex: 1 }]}>Date</Text>
            <Text style={[styles.th, { color: theme.text, width: 44, textAlign: 'center' }]}>Actions</Text>
          </View>
          {members.length === 0 ? (
            <Text style={{ color: theme.muted, fontSize: 13, padding: 14 }}>No team members on this project yet.</Text>
          ) : (
            members.slice(0, PEEK).map((m, i) => (
              <TouchableOpacity
                key={m.id ?? String(i)}
                activeOpacity={canOpenMember(m) ? 0.7 : 1}
                onPress={() => openMember(m)}
                style={[styles.tRow, { borderTopColor: theme.divider }]}
              >
                <View style={[styles.tCell, { flex: 1.5 }]}>
                  <GradientAvatar initial={initialOf(m.user_name)} size={30} fontSize={12} />
                  <Text style={{ color: theme.text, fontSize: 12, fontWeight: '500', flex: 1 }} numberOfLines={2}>{m.user_name}</Text>
                </View>
                <Text style={{ color: theme.text, fontSize: 11.5, flex: 1.1 }} numberOfLines={1}>{cap(m.role)}</Text>
                <Text style={{ color: theme.text, fontSize: 11, flex: 1 }} numberOfLines={1}>{formatDay(m.joined_at)}</Text>
                <TouchableOpacity
                  onPress={() => memberActions(m)}
                  style={{ width: 44, alignItems: 'center' }}
                  hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                  accessibilityLabel={`Actions for ${m.user_name}`}
                >
                  <Ionicons name="ellipsis-vertical" size={18} color={theme.muted} />
                </TouchableOpacity>
              </TouchableOpacity>
            ))
          )}
        </View>

        {/* Documents */}
        <SectionTitle title="Documents" theme={theme} onViewAll={() => router.push('/(app)/documents' as any)} />
        <View style={[cardStyle, { padding: 0, overflow: 'hidden' }]}>
          <View style={[styles.tHead, { backgroundColor: light ? '#F1F3FC' : 'rgba(255,255,255,0.05)' }]}>
            <Text style={[styles.th, { color: theme.text, flex: 1.6 }]}>Name</Text>
            <Text style={[styles.th, { color: theme.text, flex: 0.7 }]}>Type</Text>
            <Text style={[styles.th, { color: theme.text, flex: 1 }]}>Date</Text>
            <Text style={[styles.th, { color: theme.text, width: 44, textAlign: 'center' }]}>Actions</Text>
          </View>
          {docs === null && !docsFailed ? (
            <Text style={{ color: theme.muted, fontSize: 13, padding: 14 }}>Loading documents…</Text>
          ) : docsFailed && !docs ? (
            <TouchableOpacity onPress={loadDocs} style={{ padding: 14 }}>
              <Text style={{ color: theme.muted, fontSize: 13 }}>Could not load documents. <Text style={{ color: BRAND_PURPLE, fontWeight: '600' }}>Try again</Text></Text>
            </TouchableOpacity>
          ) : (docs ?? []).length === 0 ? (
            <Text style={{ color: theme.muted, fontSize: 13, padding: 14 }}>No documents have been uploaded to this project yet.</Text>
          ) : (
            (docs ?? []).slice(0, PEEK).map((d) => (
              <TouchableOpacity
                key={d.id}
                activeOpacity={0.7}
                onPress={() => Linking.openURL(d.file_url).catch(() => Alert.alert('Error', 'Unable to open this file.'))}
                style={[styles.tRow, { borderTopColor: theme.divider }]}
              >
                <View style={[styles.tCell, { flex: 1.6 }]}>
                  <View style={[styles.fileIcon, { backgroundColor: theme.palette.lavender.bg }]}>
                    <Ionicons name="document-text-outline" size={16} color={theme.palette.lavender.icon} />
                  </View>
                  <Text style={{ color: theme.text, fontSize: 12, fontWeight: '500', flex: 1 }} numberOfLines={2}>{d.document_name}</Text>
                </View>
                <Text style={{ color: theme.text, fontSize: 11.5, flex: 0.7 }} numberOfLines={1}>{extensionOf(d)}</Text>
                <Text style={{ color: theme.text, fontSize: 11, flex: 1 }} numberOfLines={1}>{formatDay(d.date_uploaded || d.created_at)}</Text>
                <TouchableOpacity
                  onPress={() => docActions(d)}
                  style={{ width: 44, alignItems: 'center' }}
                  hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                  accessibilityLabel={`Actions for ${d.document_name}`}
                >
                  <Ionicons name="ellipsis-vertical" size={18} color={theme.muted} />
                </TouchableOpacity>
              </TouchableOpacity>
            ))
          )}
        </View>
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
  scroll: { paddingHorizontal: 16, paddingBottom: 32 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  retry: { marginTop: 16, borderWidth: 1, borderRadius: 12, paddingHorizontal: 22, paddingVertical: 10 },
  back: { flexDirection: 'row', alignItems: 'center', marginTop: 10, marginBottom: 8, alignSelf: 'flex-start' },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 12 },
  shadow: { shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  headRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  logoBox: { width: 54, height: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  rolePill: { alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 3, marginBottom: 6 },
  detailBox: { marginTop: 14, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, gap: 12 },
  detailRow: { flexDirection: 'row', gap: 12 },
  detail: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  detailIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  headActions: { marginTop: 14, flexDirection: 'row', gap: 10 },
  btnFilled: { flex: 1, height: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  btnOutline: { flex: 1, height: 42, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  twoCol: { flexDirection: 'row', gap: 12 },
  tileTitle: { fontSize: 13.5, fontWeight: '600' },
  clientRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, marginBottom: 10 },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  viewAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  tile: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 10 },
  msHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  msNumber: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  msProgress: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  metaRow: { gap: 4, marginBottom: 10 },
  subtaskRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth },
  switchWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pill: { borderRadius: 10, paddingHorizontal: 9, paddingVertical: 3 },
  tHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11 },
  th: { fontSize: 12, fontWeight: '700' },
  tRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  tCell: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 6 },
  fileIcon: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
});
