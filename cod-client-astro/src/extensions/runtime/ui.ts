/**
 * `wocart:dashboard/ui`, the dashboard's design language for an extension's
 * screens (experimental): its components, its messages (shown by the one
 * toast host every page mounts) and its text rules. A screen built from these
 * looks and reads like the rest of the dashboard, in every language and
 * direction. The dashboard's other files stay internal.
 */
export { Alert, type AlertTone } from "@/components/ui/alert";
export { Badge, type BadgeSize, type BadgeTone } from "@/components/ui/badge";
export { Button, buttonVariants, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
export { Card } from "@/components/ui/card";
export { useConfirmDialog, type ConfirmDialogOptions, type Consequence } from "@/components/ui/confirm-dialog";
export { Dialog } from "@/components/ui/dialog";
export { DropdownItem, DropdownLink, DropdownMenu, DropdownSeparator } from "@/components/ui/dropdown-menu";
export { EmptyState } from "@/components/ui/empty-state";
export { ErrorBoundary } from "@/components/ui/error-boundary";
export { Field } from "@/components/ui/field";
export { Input, Textarea, inputClass, textareaClass } from "@/components/ui/input";
export { IconButton, LinkButton } from "@/components/ui/link-button";
export { FilterPill, ListToolbar, RowActions, StatStrip, TableSkeleton, Tabs, type StatItem, type TabItem } from "@/components/ui/list";
export { PageHeader } from "@/components/ui/page-header";
export { Select, type SelectSize, type SelectVariant } from "@/components/ui/select";
export { Skeleton } from "@/components/ui/skeleton";
export { StatCard, StatGroup, type StatCardTone } from "@/components/ui/stat-card";
export { StickyFormActions } from "@/components/ui/sticky-form-actions";
export { CellEmpty, Initial, RowTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, openRowOnClick, showRowOnClick } from "@/components/ui/table";
export { InfoTip } from "@/components/ui/tooltip";
export { ACTION_TOAST_MS, notify, type ToastAction } from "@/lib/notify";
export { makeT, type MessageValues, type Translate } from "@/i18n/core";
