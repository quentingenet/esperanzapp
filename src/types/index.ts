import type React from "react";
import type { NoteOwner, TagKind, TagSelection } from "@/utils/journal";

export type EventType = "start" | "relapse";
export type Frequency = "daily" | "weekly" | "monthly";
export type TreatmentStatus = "taken" | "missed" | "pending";
export type OnboardingKey = "privacy_accepted" | "tutorial_completed" | "user_name";

export interface Habit {
  id: string;
  label: string;
  icon: string;
  color: string;
  bgColor: string;
  startDate: string;
  createdAt: string;
  // Whether the user typed this label themselves vs. picked a preset catalog entry.
  // Undefined is treated as true (custom/renamable) — permissive default for rows/fixtures
  // that predate this field.
  isCustom?: boolean;
}

export interface HabitLog {
  id: string;
  habitId: string;
  eventType: EventType;
  eventDate: string;
}

// One free-text note per (habit or positive habit, local calendar day).
export interface DayNote {
  id: string;
  ownerId: string;
  date: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

// A word the user added to their personal list. Archived words leave the suggestions but stay
// attached to the entries that already use them.
export interface CustomTag {
  id: string;
  kind: TagKind;
  label: string;
  archived: boolean;
  createdAt: string;
}

// A tag attached to a journal entry: a relapse (trigger), a "taken" positive habit log
// (motivation) or a "missed" one (obstacle). The entry id is the habit log id.
export interface EntryTag {
  entryId: string;
  tag: TagSelection;
}

// Every journal row, as exported and imported.
export interface JournalData {
  habitNotes: DayNote[];
  positiveHabitNotes: DayNote[];
  customTags: CustomTag[];
  relapseTriggers: EntryTag[];
  positiveHabitMotivations: EntryTag[];
  positiveHabitObstacles: EntryTag[];
}

// What a journal sheet edits: the owner's note for one day and, for a relapse or a "taken"
// positive habit log, its tags.
export interface JournalTarget {
  owner: NoteOwner;
  ownerId: string;
  date: string;
  entry: { kind: TagKind; id: string } | null;
}

export interface JournalDraft {
  tags: TagSelection[];
  note: string;
}

export interface HabitStats {
  currentStreak: number;
  longestStreak: number;
  totalRelapses: number;
  averageStreak: number;
  startDate: string;
  lastRelapseDate: string | null;
  // Raw eventDate of the start that opened the running streak: "YYYY-MM-DD" (legacy, local
  // midnight) or a full timestamp. Use toInstant() before doing date math on it.
  currentStreakStart: string | null;
}

export interface Treatment {
  id: string;
  label: string;
  frequency: Frequency;
  reminderTime: string;
  reminderEnabled: boolean;
  reminderDay: number | null; // weekly: 0 to 6 (JS getDay), monthly: 0 last day or 1 to 28, null for daily
  createdAt: string;
}

export interface TreatmentLog {
  id: string;
  treatmentId: string;
  scheduledAt: string;
  status: TreatmentStatus;
}

export interface PositiveHabit {
  id: string;
  label: string;
  icon: string;
  color: string;
  bgColor: string;
  frequency: Frequency;
  reminderTime: string;
  reminderEnabled: boolean;
  reminderDay: number | null; // weekly: 0 to 6 (JS getDay), monthly: 0 last day or 1 to 28, null for daily
  createdAt: string;
  // See Habit.isCustom — same meaning, same permissive-undefined default.
  isCustom?: boolean;
  // Milestone level reached under the pre-streak (cumulative count) rules of v1.5.x and
  // earlier, frozen at upgrade so no badge is ever taken back. 0 (or undefined) for habits
  // created afterwards.
  legacyUnlockedThreshold?: number;
}

export interface PositiveHabitLog {
  id: string;
  positiveHabitId: string;
  scheduledAt: string;
  status: TreatmentStatus;
}

export interface Grade {
  // Number of days for a streak grade (GRADES), or a number of consecutive successes for a
  // positive-habit grade (POSITIVE_GRADES) — the meaning is defined by the array used.
  threshold: number;
  labelKey: string;
  emoji: string;
  messageKey: string;
  color: string;
  bgColor: string;
}

export type NavTab = "home" | "milestones" | "treatments" | "history" | "settings";

export interface BottomNavProps {
  activeTab: NavTab;
  onChange: (tab: NavTab) => void;
}

export interface GradeBadgeProps {
  grade: Grade;
  size?: "sm" | "md" | "lg";
}

export interface EmptyStateProps {
  emoji?: string;
  message: string;
}

export interface PageHeaderProps {
  title: string;
  onBack?: () => void;
}

export interface PrivacyModalProps {
  open: boolean;
  onAccept: () => void;
  readOnly?: boolean;
}

export interface OnboardingSliderProps {
  onComplete: () => void;
  onSkip: () => void;
}

export interface UserNameInputProps {
  onSave: (name: string) => void;
  onSkip: () => void;
}

export type HabitTypeId =
  | "alcohol"
  | "tobacco"
  | "sugar"
  | "cannabis"
  | "social_media"
  | "gaming"
  | "fast_food"
  | "adult_content"
  | "shopping"
  | "caffeine"
  | "screens"
  | "gambling"
  | "custom";

export interface HabitTypeConfig {
  id: HabitTypeId;
  group: "substances" | "behaviours" | "custom";
  color: string;
  bgColor: string;
  svgPath: string;
}

export type DragHandleProps = React.HTMLAttributes<HTMLElement>;

export interface HabitCardProps {
  habit: Habit;
  stats: HabitStats;
  grade: Grade;
  nextGrade: { grade: Grade; daysLeft: number } | null;
  onClick: () => void;
  onDelete: () => void;
  onEdit: () => void;
  handleProps?: DragHandleProps | undefined;
}

export interface HabitDropdownProps {
  selectedId: HabitTypeId | null;
  customLabel: string;
  onSelect: (id: HabitTypeId) => void;
  onCustomChange: (label: string) => void;
}

export interface HabitFormProps {
  onSubmit: (data: Omit<Habit, "id" | "createdAt">) => void;
  existingHabits: Habit[];
  isEmpty?: boolean;
}

export interface RelapseDialogProps {
  open: boolean;
  habit: Habit;
  stats: HabitStats;
  userName: string;
  // Raw eventDate of the habit's earliest "start" log; relapses cannot precede it.
  // Falls back to habit.startDate (local midnight) while logs are loading.
  firstStartAt?: string | undefined;
  onConfirm: (date: string) => void;
  onCancel: () => void;
}

export interface TreatmentLogButtonProps {
  // Structural: also satisfied by PositiveHabitLog, so this button is reused as-is
  // for positive habits instead of duplicated.
  todayLog: { status: TreatmentStatus } | null;
  onLog: (status: TreatmentStatus) => void;
  // i18n key prefix for the "taken"/"missed" labels — "treatments.taken" reads as
  // "Pris" (medication-specific); positive habits use "positiveHabits.taken" ("Fait").
  namespace?: "treatments" | "positiveHabits";
}

export interface TreatmentCardProps {
  treatment: Treatment;
  todayLog: TreatmentLog | null;
  onLog: (status: TreatmentStatus) => void;
  onDelete: () => void;
  onEdit: () => void;
  isExpanded: boolean;
  onToggle: () => void;
  handleProps?: DragHandleProps | undefined;
}

export interface TreatmentFormProps {
  onSubmit: (data: Omit<Treatment, "id" | "createdAt">) => void;
  isEmpty?: boolean;
}

export interface OccurrenceCalendarProps {
  entityId: string;
  frequency: Frequency;
  reminderDay: number | null;
  createdAt: string;
  getStatusMap: (entityId: string) => Promise<Record<string, TreatmentStatus>>;
  onLogDate?: (date: string, status: TreatmentStatus) => Promise<void>;
  // i18n key prefix for status labels — see TreatmentLogButtonProps.namespace.
  namespace?: "treatments" | "positiveHabits";
  // Days with a journal note, marked on the calendar.
  notedDates?: ReadonlySet<string>;
  // When set, the day dialog offers to open the day's journal (note and motivations).
  onOpenJournal?: (date: string) => void;
}

export type PositiveHabitTypeId =
  "sport" | "reading" | "meditation" | "tidying" | "healthyEating" | "custom";

export interface PositiveHabitTypeConfig {
  id: PositiveHabitTypeId;
  group: "activities" | "custom";
  color: string;
  bgColor: string;
  svgPath: string;
}

export interface PositiveHabitDropdownProps {
  selectedId: PositiveHabitTypeId | null;
  customLabel: string;
  onSelect: (id: PositiveHabitTypeId) => void;
  onCustomChange: (label: string) => void;
}

export interface PositiveHabitCardProps {
  positiveHabit: PositiveHabit;
  todayLog: PositiveHabitLog | null;
  onLog: (status: TreatmentStatus) => void;
  onDelete: () => void;
  onEdit: () => void;
  isExpanded: boolean;
  onToggle: () => void;
  handleProps?: DragHandleProps | undefined;
}

export interface PositiveHabitFormProps {
  onSubmit: (data: Omit<PositiveHabit, "id" | "createdAt">) => void;
  existingPositiveHabits: PositiveHabit[];
  isEmpty?: boolean;
}
