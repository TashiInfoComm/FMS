/**
 * Users list at `/users`: loads `GET /admin/users` with search, optional `status`, optional `role`,
 * and — for Super admin — optional `agency_id`, `department_id`, `division_id`, and `sub_division_id`
 * from master organogram lists. Maps flexible API shapes to table rows, respects CRUD flags from
 * `useRouteCrudPermissions('/users')`, and wires Detail / Edit / Delete navigation
 * (links avoid Radix `asChild` + Router issues).
 */
import { LayoutGrid, Pencil, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ReportOrgFilters } from "@/features/reports/components/ReportCommonFilters";
import {
  EMPTY_REPORT_ORG_FILTER,
  type ReportOrgFilterValues,
} from "@/features/reports/lib/report-common-filters";
import { realmRoleNamesFromUserRecord } from "@/features/user/lib/users-api";
import { fetchAdminRoleOptions } from "@/features/user/lib/roles-api";
import { apiDelete, apiGet, apiPost } from "@/services/apiClient";
import { cn } from "@/lib/utils";
import { DeleteDialog } from "@/shared/components/DeleteDialog";
import { PageHeader } from "@/shared/components/PageHeader";
import {
  ActivateRowActionButton,
  DeactivateRowActionButton,
  DeleteRowActionButton,
  DetailRowActionButton,
  detailRowActionButtonClassName,
  EditRowActionButton,
  editRowActionButtonClassName,
  rowActionsContainerClassName,
} from "@/shared/components/TableRowActionButtons";
import { TablePagination } from "@/shared/components/TablePagination";
import { useAccessControl } from "@/shared/hooks/useAccessControl";
import { useListQueryState, withListReturnTo } from "@/shared/hooks/useListQueryState";
import { useRouteCrudPermissions } from "@/shared/hooks/useRouteCrudPermissions";
import { roleMatches } from "@/shared/lib/designated-mto-access";
import { formatRealmRoleDisplayName } from "@/shared/lib/format-realm-role-display";
import { showErrorToast, showSuccessToast } from "@/shared/lib/toast";
import { applyPagination } from "@/shared/utils/pagination";

type ApiRecord = Record<string, unknown>;

type UserRow = {
  id: string;
  name: string;
  contact: string;
  email: string;
  username: string;
  roles: string[];
  enabled: boolean;
  status: string;
};

/** First role as plain text (like other columns); additional roles open in a popover of badges. */
function UserRolesListValue({ roles }: { roles: string[] }) {
  if (roles.length === 0) {
    return (
      <span className="text-[var(--fms-text-subheading)]">—</span>
    );
  }
  const firstLabel = formatRealmRoleDisplayName(roles[0]);
  const rest = roles.slice(1);
  if (rest.length === 0) {
    return <span>{firstLabel}</span>;
  }
  return (
    <span className="inline-flex max-w-[14rem] flex-wrap items-baseline gap-x-1.5 gap-y-1">
      <span>{firstLabel}</span>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="link"
            size="xs"
            className="inline h-auto min-h-0 px-0 py-0 underline-offset-2"
            aria-label={`${rest.length} more roles`}
          >
            +{rest.length}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto max-w-xs" align="start">
          <div className="flex flex-wrap gap-1.5">
            {rest.map((role) => (
              <Badge key={role} variant="secondary" className="font-normal">
                {formatRealmRoleDisplayName(role)}
              </Badge>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </span>
  );
}

/** Coerces API scalars to trimmed string; numbers become string; everything else → `""`. */
function toText(value: unknown) {
  return typeof value === "string"
    ? value
    : typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : "";
}

/** Returns the first array-valued list field on a single response object (items, users, data[], …). */
function arrayFromEnvelope(obj: ApiRecord): unknown[] | null {
  const keys = [
    "items",
    "results",
    "users",
    "records",
    "rows",
    "list",
    "data",
  ] as const;
  for (const key of keys) {
    const v = obj[key];
    if (Array.isArray(v)) return v;
  }
  return null;
}

/**
 * Flattens common paginated JSON envelopes to a `Record[]`: top-level array, `{ data: [] }`,
 * or `{ data: { users|items|… } }` so one code path works across backends.
 */
function toArray(payload: unknown): ApiRecord[] {
  if (Array.isArray(payload))
    return payload.filter(
      (item): item is ApiRecord => !!item && typeof item === "object",
    );
  if (!payload || typeof payload !== "object") return [];
  const root = payload as ApiRecord;

  const direct = arrayFromEnvelope(root);
  if (direct)
    return direct.filter(
      (item): item is ApiRecord => !!item && typeof item === "object",
    );

  const data = root.data;
  if (Array.isArray(data)) {
    return data.filter(
      (item): item is ApiRecord => !!item && typeof item === "object",
    );
  }
  if (data && typeof data === "object") {
    const nested = arrayFromEnvelope(data as ApiRecord);
    if (nested)
      return nested.filter(
        (item): item is ApiRecord => !!item && typeof item === "object",
      );
  }

  return [];
}

/** Stable user id for routes and DELETE: prefers `id`, then `user_id`, uuid-style keys. */
function toId(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value.trim()) return value.trim();
  return "";
}

/** Human-readable display name from whichever name fields the API sends. */
function toName(record: ApiRecord) {
  const name = toText(record.name);
  if (name) return name;
  const first = toText(record.first_name);
  const last = toText(record.last_name);
  if (first || last) return [first, last].filter(Boolean).join(" ").trim();
  return toText(record.full_name) || toText(record.username) || "-";
}

/** Picks the first non-empty phone-style field for the Contact column. */
function toContact(record: ApiRecord) {
  return toText(record.contact_no) || "-";
}

/** Login id for the Username column. */
function toUsername(record: ApiRecord) {
  return toText(record.username) || "-";
}

/** Email column; falls back to `-` when missing. */
function toEmail(record: ApiRecord) {
  return toText(record.email) || "-";
}

/** Flattens `{ user: { … } }` / `{ profile: { … } }` list rows so fields align with flat detail payloads. */
function mergeNestedUserEnvelope(record: ApiRecord): ApiRecord {
  let merged: ApiRecord = { ...record };
  const u = record.user;
  if (u && typeof u === "object" && !Array.isArray(u)) {
    merged = { ...merged, ...(u as ApiRecord) };
  }
  const p = record.profile;
  if (p && typeof p === "object" && !Array.isArray(p)) {
    merged = { ...merged, ...(p as ApiRecord) };
  }
  return merged;
}

/** Registration / approval status; coerces to string (React renders `undefined` / most booleans as empty). */
function pickStatus(record: ApiRecord): string {
  const attrs = record.attributes;
  const fromAttributes = (): string => {
    if (!attrs || typeof attrs !== "object" || Array.isArray(attrs)) return "";
    const a = attrs as Record<string, unknown>;
    for (const key of ["status"]) {
      const v = a[key];
      if (typeof v === "string" && v.trim()) return v.trim();
      if (Array.isArray(v) && typeof v[0] === "string" && v[0].trim())
        return v[0].trim();
    }
    return "";
  };

  const direct =
    toText(record.status) ||
    toText(record.user_status) ||
    toText(record.account_status) ||
    toText(record.registration_status) ||
    toText(record.approval_status) ||
    toText((record as { userStatus?: unknown }).userStatus) ||
    toText((record as { accountStatus?: unknown }).accountStatus);

  const raw = record.status;
  if (!direct && raw && typeof raw === "object" && !Array.isArray(raw)) {
    const code =
      toText((raw as ApiRecord).code) || toText((raw as ApiRecord).value);
    if (code) return code;
  }

  return direct || fromAttributes() || "-";
}

function parseEnabledFlag(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (Array.isArray(value) && value.length > 0) return parseEnabledFlag(value[0]);
  if (typeof value === "string") {
    const key = value.trim().toLowerCase();
    if (["false", "0", "no", "inactive", "deactivated", "disabled"].includes(key)) return false;
    if (["true", "1", "yes", "active", "activated", "enabled"].includes(key)) return true;
  }
  return null;
}

/** Account on/off flag. Missing values stay active so the list offers Deactivate. */
function pickEnabled(record: ApiRecord): boolean {
  const keys = ["enabled", "is_active", "isActive", "active", "account_enabled", "accountEnabled"] as const;
  for (const key of keys) {
    const parsed = parseEnabledFlag(record[key]);
    if (parsed != null) return parsed;
  }
  const attrs = record.attributes;
  if (attrs && typeof attrs === "object" && !Array.isArray(attrs)) {
    const a = attrs as ApiRecord;
    for (const key of keys) {
      const parsed = parseEnabledFlag(a[key]);
      if (parsed != null) return parsed;
    }
  }
  const status = pickStatus(record).trim().toLowerCase();
  if (["deactivated", "inactive", "disabled", "suspended"].includes(status)) return false;
  return true;
}

/** List cell text color for known registration statuses. */
function statusDisplayClass(status: string) {
  const key = status.trim().toLowerCase();
  if (key === "approved")
    return "text-xs text-[var(--fms-success-text)] font-medium";
  if (key === "pending")
    return "text-xs text-[var(--fms-info-text)] font-medium";
  if (key === "rejected" || key === "deactivated")
    return "text-xs text-[var(--fms-error-text)] font-medium";
  return "text-xs";
}

/** Maps raw API records into the row shape used by the table and keys. */
function mapUserRows(records: ApiRecord[]): UserRow[] {
  return records.map((raw) => {
    const record = mergeNestedUserEnvelope(raw);
    const id = toId(
      record.id ??
        record.user_id ??
        record.uuid ??
        record.keycloak_id ??
        record.keycloak_user_id,
    );
    return {
      id,
      name: toName(record),
      contact: toContact(record),
      email: toEmail(record),
      username: toUsername(record),
      roles: realmRoleNamesFromUserRecord(record),
      enabled: pickEnabled(record),
      status: pickStatus(record),
    };
  });
}

/** Registration status values sent to `GET /admin/users` (aligned with table display casing). */
const USER_STATUS_FILTER_OPTIONS = [
  { apiValue: "PENDING", label: "Pending" },
  { apiValue: "APPROVED", label: "Approved" },
  { apiValue: "REJECTED", label: "Rejected" },
  { apiValue: "DEACTIVATED", label: "Deactivated" },
] as const;

/** Sentinel for Radix Select (no empty `value` on items); maps to omitted `status` query param. */
const USER_STATUS_FILTER_ALL = "__all__";

type UsersListOrgFilter = {
  agencyId?: string;
  departmentId?: string;
  divisionId?: string;
  subDivisionId?: string;
};

/** Builds the list query path; omits empty filters so strict backends do not error. */
function usersListPath(
  search: string,
  status: string,
  roleName: string,
  page: number,
  pageSize: number,
  org?: UsersListOrgFilter,
) {
  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("page_size", String(pageSize));
  const q = search.trim();
  if (q) params.set("search", q);
  const st = status.trim();
  if (st) params.set("status", st);
  const role = roleName.trim();
  if (role) params.set("role", role);
  const agencyId = org?.agencyId?.trim() ?? "";
  const departmentId = org?.departmentId?.trim() ?? "";
  const divisionId = org?.divisionId?.trim() ?? "";
  const subDivisionId = org?.subDivisionId?.trim() ?? "";
  if (agencyId) params.set("agency_id", agencyId);
  if (departmentId) params.set("department_id", departmentId);
  if (divisionId) params.set("division_id", divisionId);
  if (subDivisionId) params.set("sub_division_id", subDivisionId);
  return `/admin/users?${params.toString()}`;
}

/** Styles for the “Detail” router link (same look as `DetailRowActionButton`, no `asChild`). */
const viewLinkClassName = cn(
  detailRowActionButtonClassName,
  "inline-flex items-center justify-center px-2.5 text-sm font-medium no-underline",
);

/** Styles for the “Edit” router link to `/users/:id/edit`. */
const editLinkClassName = cn(
  editRowActionButtonClassName,
  "inline-flex items-center justify-center px-2.5 text-sm font-medium no-underline",
);

type UserStatusFilterSelectProps = {
  value: string;
  onValueChange: (apiValue: string) => void;
};

const USER_LIST_SKELETON_CAP = 8;

function UsersTableSkeletonBody({ rowCount }: { rowCount: number }) {
  return (
    <>
      {Array.from({ length: rowCount }).map((_, i) => (
        <tr
          key={`user-sk-${i}`}
          className="border-t border-[var(--fms-strokes)]"
        >
          <td className="px-4 py-3">
            <Skeleton className="h-4 w-8" />
          </td>
          <td className="px-4 py-3">
            <Skeleton className="h-4 w-[min(100%,12rem)]" />
          </td>
          <td className="px-4 py-3">
            <Skeleton className="h-4 w-24" />
          </td>
          <td className="px-4 py-3">
            <Skeleton className="h-4 w-[min(100%,14rem)]" />
          </td>
          <td className="px-4 py-3">
            <Skeleton className="h-4 w-28" />
          </td>
          <td className="px-4 py-3">
            <div className="flex flex-wrap gap-1.5">
              <Skeleton className="h-5 w-16 rounded-md" />
              <Skeleton className="h-5 w-20 rounded-md" />
            </div>
          </td>
          <td className="px-4 py-3">
            <Skeleton className="h-4 w-20" />
          </td>
          <td className="px-4 py-3">
            <div className="flex justify-center gap-2">
              <Skeleton className="h-8 w-16" />
              <Skeleton className="h-8 w-14" />
              <Skeleton className="h-8 w-8" />
            </div>
          </td>
        </tr>
      ))}
    </>
  );
}

function UsersMobileCardSkeleton({ rowCount }: { rowCount: number }) {
  return (
    <>
      {Array.from({ length: rowCount }).map((_, i) => (
        <div
          key={`user-m-sk-${i}`}
          className="space-y-2 rounded-lg border border-[var(--fms-strokes)] bg-white p-3"
        >
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-full max-w-xs" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-full max-w-sm" />
          <Skeleton className="h-4 w-36" />
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <Skeleton className="h-5 w-14 rounded-md" />
            <Skeleton className="h-5 w-20 rounded-md" />
          </div>
          <Skeleton className="h-4 w-24" />
          <div className="flex flex-wrap gap-2 pt-2">
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-8 w-14" />
            <Skeleton className="h-8 w-8" />
          </div>
        </div>
      ))}
    </>
  );
}

/** Sentinel for Radix Select (no empty `value` on items); maps to omitted `role_name` query param. */
const USER_ROLE_FILTER_ALL = "__all_roles__";

type UserRoleFilterSelectProps = {
  value: string;
  onValueChange: (roleName: string) => void;
  options: { roleName: string; description: string }[];
  loading?: boolean;
};

/** Status filter dropdown (`Approved` / `Pending` / `Rejected`, or all). */
function UserStatusFilterSelect({
  value,
  onValueChange,
}: UserStatusFilterSelectProps) {
  const selectValue =
    value.trim() === "" ? USER_STATUS_FILTER_ALL : value.trim();

  return (
    <Select
      value={selectValue}
      onValueChange={(next) =>
        onValueChange(next === USER_STATUS_FILTER_ALL ? "" : next)
      }
    >
      <SelectTrigger className="w-full max-w-[220px]">
        <SelectValue placeholder="Filter by status…" />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectItem value={USER_STATUS_FILTER_ALL}>All statuses</SelectItem>
        {USER_STATUS_FILTER_OPTIONS.map((o) => (
          <SelectItem key={o.apiValue} value={o.apiValue}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Role filter dropdown from GET `/admin/roles`; sends `role_name` to the users list API. */
function UserRoleFilterSelect({
  value,
  onValueChange,
  options,
  loading,
}: UserRoleFilterSelectProps) {
  const selectValue = value.trim() === "" ? USER_ROLE_FILTER_ALL : value.trim();

  return (
    <Select
      value={selectValue}
      onValueChange={(next) =>
        onValueChange(next === USER_ROLE_FILTER_ALL ? "" : next)
      }
      disabled={loading}
    >
      <SelectTrigger className="w-full max-w-[220px]">
        <SelectValue placeholder={loading ? "Loading roles…" : "Filter by role…"} />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectItem value={USER_ROLE_FILTER_ALL}>All roles</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.roleName} value={o.roleName}>
            {formatRealmRoleDisplayName(o.roleName)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Route: `/users`. Fetches user list, applies server/client pagination metadata, gates UI by `canRead`/`canCreate`/`canDelete`.
 */
export function CreateUserListPage() {
  const {
    search,
    setSearch,
    page,
    setPage,
    pageSize,
    setPageSize,
    getFilter,
    setFilter,
    setFilters,
    returnTo,
  } = useListQueryState();
  const statusFilter = getFilter("status");
  const roleFilter = getFilter("role");
  const org: ReportOrgFilterValues = {
    ...EMPTY_REPORT_ORG_FILTER,
    agencyId: getFilter("agency_id"),
    agencyCode: getFilter("agency_code"),
    departmentId: getFilter("department_id"),
    departmentCode: getFilter("department_code"),
    divisionId: getFilter("division_id"),
    divisionCode: getFilter("division_code"),
    subDivisionId: getFilter("sub_division_id"),
  };
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [accountAction, setAccountAction] = useState<{
    id: string;
    action: "activate" | "deactivate";
  } | null>(null);
  const queryClient = useQueryClient();
  const crud = useRouteCrudPermissions("/users");
  const { role, apiRoleName } = useAccessControl();
  const canFilterUsersByOrg =
    roleMatches(role, "fms-super-admin") ||
    roleMatches(apiRoleName, "fms-super-admin");
  const navigate = useNavigate();
  const orgFilter = canFilterUsersByOrg
    ? {
        agencyId: org.agencyId,
        departmentId: org.departmentId,
        divisionId: org.divisionId,
        subDivisionId: org.subDivisionId,
      }
    : undefined;

  const rolesQuery = useQuery({
    queryKey: ["admin-roles", "user-list-filter"],
    queryFn: () => fetchAdminRoleOptions(),
    staleTime: 60_000,
    enabled: !crud.isResolved || crud.canRead,
  });

  const listQuery = useQuery({
    queryKey: [
      "admin-users",
      search,
      statusFilter,
      roleFilter,
      page,
      pageSize,
      orgFilter?.agencyId ?? "",
      orgFilter?.departmentId ?? "",
      orgFilter?.divisionId ?? "",
      orgFilter?.subDivisionId ?? "",
    ],
    queryFn: async () => {
      const payload = await apiGet<unknown>(
        usersListPath(
          search,
          statusFilter,
          roleFilter,
          page,
          pageSize,
          orgFilter,
        ),
      );
      const records = mapUserRows(toArray(payload));
      const paged = applyPagination(payload, records, page, pageSize, {
        page,
        pageSize,
        pageLength: records.length,
      });
      return {
        rows: paged.rows,
        totalCount: paged.totalCount,
        totalPages: paged.totalPages,
        effectivePageSize: paged.effectivePageSize,
        serialBase: paged.serialBase,
      };
    },
  });

  const accountMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "activate" | "deactivate" }) => {
      if (!crud.canUpdate) {
        throw new Error("You do not have permission to update users.");
      }
      return apiPost<unknown, Record<string, never>>(
        `/admin/users/${encodeURIComponent(id)}/${action}`,
        {},
      );
    },
    onSuccess: (_data, variables) => {
      showSuccessToast(
        variables.action === "activate"
          ? "User activated successfully"
          : "User deactivated successfully",
      );
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
    onError: (error, variables) => {
      const fallback =
        variables.action === "activate"
          ? "Failed to activate user"
          : "Failed to deactivate user";
      showErrorToast(error instanceof Error ? error.message : fallback);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => {
      if (!crud.canDelete) {
        throw new Error("You do not have permission to delete users.");
      }
      return apiDelete<unknown>(`/admin/users/${encodeURIComponent(id)}`);
    },
    onSuccess: () => {
      showSuccessToast("User removed successfully");
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
    onError: (error) => {
      const message =
        error instanceof Error ? error.message : "Failed to delete user";
      showErrorToast(message);
    },
  });

  const rows = useMemo(
    () => listQuery.data?.rows ?? [],
    [listQuery.data?.rows],
  );
  const totalCount = listQuery.data?.totalCount ?? rows.length;
  const effectivePageSize = listQuery.data?.effectivePageSize ?? pageSize;
  const totalPages =
    listQuery.data?.totalPages ??
    Math.max(1, Math.ceil(totalCount / Math.max(1, effectivePageSize)));
  const serialBase = listQuery.data?.serialBase ?? (page - 1) * pageSize;
  const userListSkeletonRows = Math.min(pageSize, USER_LIST_SKELETON_CAP);

  const askAccountAction = (id: string, action: "activate" | "deactivate") => {
    if (!crud.canUpdate) return;
    if (!id) {
      showErrorToast(`Cannot ${action}: missing user id`);
      return;
    }
    setAccountAction({ id, action });
  };

  const onConfirmAccountAction = () => {
    if (!crud.canUpdate || !accountAction) return;
    accountMutation.mutate(accountAction, {
      onSettled: () => setAccountAction(null),
    });
  };

  /** Opens delete dialog after permission + id checks. */
  const askDelete = (id: string) => {
    if (!crud.canDelete) return;
    if (!id) {
      showErrorToast("Cannot delete: missing user id");
      return;
    }
    setSelectedId(id);
    setDeleteOpen(true);
  };

  /** Confirms delete: runs mutation then clears `selectedId` in `onSettled`. */
  const onConfirmDelete = () => {
    if (!crud.canDelete) return;
    if (selectedId === null) return;
    deleteMutation.mutate(selectedId, {
      onSettled: () => setSelectedId(null),
    });
  };

  const listError = listQuery.isError
    ? listQuery.error instanceof Error
      ? listQuery.error.message
      : "Failed to load users"
    : null;

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader
          title="User Management"
          subtitle="Manage user records and configurations"
        />
        {crud.canCreate ? (
          <Button asChild className="w-full sm:w-auto">
            <Link to="/users/add" state={withListReturnTo(returnTo)}>
              <Plus className="mr-1 h-4 w-4" />
              Add New
            </Link>
          </Button>
        ) : null}
      </div>

      <Card className="min-w-0 rounded-xl border border-[var(--fms-strokes)] bg-white p-2 sm:p-4">
        <CardContent className="min-w-0 space-y-4 p-0">
          <div className="flex flex-col gap-3">
            {crud.canRead && canFilterUsersByOrg ? (
              <ReportOrgFilters
                org={org}
                onOrgChange={(next) => {
                  const merged = { ...org, ...next };
                  setFilters({
                    agency_id: { value: merged.agencyId },
                    agency_code: { value: merged.agencyCode },
                    department_id: { value: merged.departmentId },
                    department_code: { value: merged.departmentCode },
                    division_id: { value: merged.divisionId },
                    division_code: { value: merged.divisionCode },
                    sub_division_id: { value: merged.subDivisionId },
                  });
                }}
              />
            ) : null}
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end sm:gap-3">
              <UserRoleFilterSelect
                value={roleFilter}
                options={rolesQuery.data ?? []}
                loading={rolesQuery.isLoading}
                onValueChange={(next) => {
                  setFilter("role", next);
                }}
              />
              <UserStatusFilterSelect
                value={statusFilter}
                onValueChange={(next) => {
                  setFilter("status", next);
                }}
              />
              <div className="relative w-full max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--fms-text-subheading)]" />
                <Input
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                  }}
                  placeholder="Search name, username, email…"
                  className="pl-9"
                />
              </div>
            </div>
          </div>

          <div className="hidden w-full min-w-0 overflow-x-auto rounded-lg border border-[var(--fms-strokes)] md:block">
            <table className="w-max min-w-full text-sm">
              <thead className="bg-[#f6f6f7] text-[var(--fms-text-header)]">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Sl.No</th>
                  <th className="px-4 py-3 text-left font-semibold">Name</th>
                  <th className="px-4 py-3 text-left font-semibold">
                    Username
                  </th>
                  <th className="px-4 py-3 text-left font-semibold">Contact</th>
                  <th className="px-4 py-3 text-left font-semibold">Email</th>

                  <th className="px-4 py-3 text-left font-semibold">Role</th>
                  <th className="px-4 py-3 text-left font-semibold">Status</th>
                  <th className="px-4 py-3 text-center font-semibold">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {listQuery.isLoading ? (
                  <UsersTableSkeletonBody rowCount={userListSkeletonRows} />
                ) : listError ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={8}
                      className="px-4 py-6 text-center text-[var(--fms-delete)]"
                    >
                      {listError}
                    </td>
                  </tr>
                ) : crud.isResolved && !crud.canRead ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={8}
                      className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                    >
                      You do not have permission to view this data.
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={8}
                      className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                    >
                      No users found.
                    </td>
                  </tr>
                ) : (
                  rows.map((user, index) => (
                    <tr
                      key={user.id || `user-${serialBase + index}`}
                      className="border-t border-[var(--fms-strokes)]"
                    >
                      <td className="px-4 py-3">{serialBase + index + 1}</td>
                      <td className="px-4 py-3">{user.name}</td>
                      <td className="px-4 py-3">{user.username}</td>
                      <td className="px-4 py-3">{user.contact}</td>
                      <td className="px-4 py-3">{user.email}</td>

                      <td className="px-4 py-3 capitalize">
                        <UserRolesListValue roles={user.roles} />
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn(statusDisplayClass(user.status))}>
                          {user.status}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        <div className={rowActionsContainerClassName}>
                          <DetailRowActionButton
                            type="button"
                            disabled={!crud.canRead}
                            onClick={() =>
                              navigate(`/users/${encodeURIComponent(user.id)}`, {
                                state: withListReturnTo(returnTo),
                              })
                            }
                          />
                          <EditRowActionButton
                            type="button"
                            disabled={!crud.canUpdate}
                            onClick={() =>
                              navigate(
                                `/users/${encodeURIComponent(user.id)}/edit`,
                                { state: withListReturnTo(returnTo) },
                              )
                            }
                          />
                          
                          {user.enabled ? (
                            <DeactivateRowActionButton
                              type="button"
                              disabled={
                                !crud.canUpdate ||
                                !user.id ||
                                (accountMutation.isPending &&
                                  accountMutation.variables?.id === user.id)
                              }
                              onClick={() => askAccountAction(user.id, "deactivate")}
                            />
                          ) : (
                            <ActivateRowActionButton
                              type="button"
                              disabled={
                                !crud.canUpdate ||
                                !user.id ||
                                (accountMutation.isPending &&
                                  accountMutation.variables?.id === user.id)
                              }
                              onClick={() => askAccountAction(user.id, "activate")}
                            />
                          )}
                          {/* <DeleteRowActionButton
                            type="button"
                            disabled={!crud.canDelete || !user.id}
                            onClick={() => askDelete(user.id)}
                          /> */}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="space-y-3 md:hidden">
            {listQuery.isLoading ? (
              <UsersMobileCardSkeleton rowCount={userListSkeletonRows} />
            ) : listError ? (
              <p className="py-6 text-center text-[var(--fms-delete)]">
                {listError}
              </p>
            ) : crud.isResolved && !crud.canRead ? (
              <p className="py-6 text-center text-[var(--fms-text-subheading)]">
                You do not have permission to view this data.
              </p>
            ) : rows.length === 0 ? (
              <p className="py-6 text-center text-[var(--fms-text-subheading)]">
                No users found.
              </p>
            ) : (
              rows.map((user, index) => (
                <div
                  key={user.id || `user-m-${serialBase + index}`}
                  className="rounded-lg border border-[var(--fms-strokes)] bg-white p-3"
                >
                  <p className="text-sm text-[var(--fms-text-subheading)]">
                    <span className="font-medium text-[var(--fms-text-header)]">
                      Sl.No:
                    </span>{" "}
                    {serialBase + index + 1}
                  </p>
                  <p className="text-sm text-[var(--fms-text-subheading)]">
                    <span className="font-medium text-[var(--fms-text-header)]">
                      Name:
                    </span>{" "}
                    {user.name}
                  </p>
                  <p className="text-sm text-[var(--fms-text-subheading)]">
                    <span className="font-medium text-[var(--fms-text-header)]">
                      Contact:
                    </span>{" "}
                    {user.contact}
                  </p>
                  <p className="text-sm text-[var(--fms-text-subheading)]">
                    <span className="font-medium text-[var(--fms-text-header)]">
                      Email:
                    </span>{" "}
                    {user.email}
                  </p>
                  <p className="text-sm text-[var(--fms-text-subheading)]">
                    <span className="font-medium text-[var(--fms-text-header)]">
                      Username:
                    </span>{" "}
                    {user.username}
                  </p>
                  <p className="text-sm text-[var(--fms-text-subheading)]">
                    <span className="font-medium text-[var(--fms-text-header)]">
                      Role:
                    </span>{" "}
                    <UserRolesListValue roles={user.roles} />
                  </p>
                  <p className="text-sm text-[var(--fms-text-subheading)]">
                    <span className="font-medium text-[var(--fms-text-header)]">
                      Status:
                    </span>{" "}
                    {user.status}
                  </p>
                  <div className={`mt-3 ${rowActionsContainerClassName}`}>
                    {user.id ? (
                      <Link
                        to={`/users/${encodeURIComponent(user.id)}`}
                        state={withListReturnTo(returnTo)}
                        className={viewLinkClassName}
                        aria-label="View user"
                      >
                        <LayoutGrid aria-hidden className="size-3.5 shrink-0" />
                        View
                      </Link>
                    ) : (
                      <span
                        className={cn(
                          viewLinkClassName,
                          "pointer-events-none opacity-45",
                        )}
                        aria-disabled
                      >
                        <LayoutGrid aria-hidden className="size-3.5 shrink-0" />
                        View
                      </span>
                    )}
                    {user.id ? (
                      <Link
                        to={`/users/${encodeURIComponent(user.id)}/edit`}
                        state={withListReturnTo(returnTo)}
                        className={editLinkClassName}
                        aria-label="Edit user"
                      >
                        <Pencil aria-hidden className="size-3.5 shrink-0" />
                        Edit
                      </Link>
                    ) : (
                      <span
                        className={cn(
                          editLinkClassName,
                          "pointer-events-none opacity-45",
                        )}
                        aria-disabled
                      >
                        <Pencil aria-hidden className="size-3.5 shrink-0" />
                        Edit
                      </span>
                    )}
                    {user.enabled ? (
                      <DeactivateRowActionButton
                        type="button"
                        disabled={
                          !crud.canUpdate ||
                          !user.id ||
                          (accountMutation.isPending &&
                            accountMutation.variables?.id === user.id)
                        }
                        onClick={() => askAccountAction(user.id, "deactivate")}
                      />
                    ) : (
                      <ActivateRowActionButton
                        type="button"
                        disabled={
                          !crud.canUpdate ||
                          !user.id ||
                          (accountMutation.isPending &&
                            accountMutation.variables?.id === user.id)
                        }
                        onClick={() => askAccountAction(user.id, "activate")}
                      />
                    )}
                    <DeleteRowActionButton
                      type="button"
                      disabled={!crud.canDelete || !user.id}
                      onClick={() => askDelete(user.id)}
                    />
                  </div>
                </div>
              ))
            )}
          </div>

          <TablePagination
            page={page}
            totalPages={totalPages}
            pageSize={effectivePageSize}
            totalCount={totalCount}
            onPageChange={(nextPage) =>
              setPage(Math.max(1, Math.min(nextPage, totalPages)))
            }
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize);
            }}
          />
        </CardContent>
      </Card>

      <DeleteDialog
        open={accountAction != null}
        onOpenChange={(open) => {
          if (!open) setAccountAction(null);
        }}
        onConfirm={onConfirmAccountAction}
        title={accountAction?.action === "activate" ? "Activate User" : "Deactivate User"}
        description={
          accountAction?.action === "activate"
            ? "Are you sure you want to activate this user? They will be able to sign in again."
            : "Are you sure you want to deactivate this user? They will not be able to sign in until the account is activated again."
        }
        confirmLabel={accountAction?.action === "activate" ? "Activate" : "Deactivate"}
      />

      <DeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onConfirm={onConfirmDelete}
        title="Delete User"
        description="Are you sure you want to delete this user? This action cannot be undone."
      />
    </section>
  );
}
