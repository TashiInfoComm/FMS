// Agency assignments: GET `/vehicles/agency-assignments/{vehicle_id}`, create/edit via POST/PUT `/vehicles/agency-assignment`.
import { Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  mergeQuotaOrgScopeAutocompleteOptions,
  orgScopeOptionKey,
  profileToOrgScopeOption,
  profileToOrgScopeOptions,
  resolveCurrentUserId,
  resolveQuotaOrgScopeOptions,
} from "@/features/fuel/lib/quota-configuration-api";
import type { AssignmentEntityType } from "@/features/vehicles/lib/vehicle-agency-assignment-api";
import type { AdminGroupNode } from "@/features/user/lib/groups-api";
import {
  buildOrgScopeKey,
  fetchAdminAgencyGroupNodes,
  fetchAdminAgencyGroupNodesPage,
  fetchAdminDepartmentGroupNodesPage,
  fetchAdminDivisionGroupNodesPage,
  fetchAdminSubDivisionGroupNodesPage,
  fetchVehicleAgencyAssignments,
  orgScopeKeyFromAssignment,
  postVehicleAgencyAssignment,
  putVehicleAgencyAssignment,
  resolveAssignmentPayload,
  resolveAssignmentPayloadFromOrgScopeKey,
  type VehicleAgencyAssignmentBody,
  type VehicleAgencyAssignmentListItem,
} from "@/features/vehicles/lib/vehicle-agency-assignment-api";
import type { ApiRecord } from "@/features/user/lib/roles-api";
import { fetchUserOrgScopes } from "@/features/user/lib/user-org-scopes-api";
import {
  fetchUserOrganogramDisplayNames,
  mapUserDetailFields,
} from "@/features/user/lib/users-api";
import { useUserStore } from "@/services/user-store";
import { SearchableAutocomplete } from "@/shared/components/SearchableAutocomplete";
import type { SearchableAutocompleteOption } from "@/shared/components/SearchableAutocomplete";
import { usePagedDropdown } from "@/shared/hooks/usePagedDropdown";
import { showErrorToast, showSuccessToast } from "@/shared/lib/toast";
import { BackToListButton } from "@/shared/components/BackToListButton";
import { PageHeader } from "@/shared/components/PageHeader";
import { useAccessControl } from "@/shared/hooks/useAccessControl";
import { useRouteCrudPermissions } from "@/shared/hooks/useRouteCrudPermissions";
import { roleMatches } from "@/shared/lib/designated-mto-access";

function asRecord(user: unknown): ApiRecord | null {
  if (user && typeof user === "object" && !Array.isArray(user)) {
    return user as ApiRecord;
  }
  return null;
}

function formatEntityTypeLabel(t: AssignmentEntityType): string {
  switch (t) {
    case "AGENCY":
      return "Agency";
    case "DEPARTMENT":
      return "Department";
    case "DIVISION":
      return "Division";
    case "SUBDIVISION":
      return "Sub division";
  }
}

function resolveAssignmentDisplayName(
  row: VehicleAgencyAssignmentListItem,
  orgLabelByKey: Map<string, string>,
): string {
  if (row.label) return row.label;
  const key = orgScopeKeyFromAssignment(row.entityType, row.entityId);
  return orgLabelByKey.get(key) ?? row.entityId;
}

function yesNoBadge(yes: boolean) {
  return (
    <span
      className={
        yes
          ? "rounded-full bg-[#d7f8e8] px-2 py-1 text-xs text-[#0f8e5c]"
          : "rounded-full bg-[#f0f0f2] px-2 py-1 text-xs text-[var(--fms-text-subheading)]"
      }
    >
      {yes ? "Yes" : "No"}
    </span>
  );
}

function useAgencyAssignmentOrgOptions(enabled: boolean) {
  const { role, apiRoleName } = useAccessControl();
  const useMasterAgencies =
    roleMatches(role, "fms-super-admin") || roleMatches(apiRoleName, "fms-super-admin");
  const user = useUserStore((state) => state.user);
  const profileRecord = asRecord(user);
  const currentUserId = resolveCurrentUserId(profileRecord);

  const masterAgenciesQuery = useQuery({
    queryKey: ["vehicles", "agency-assignment", "master-agencies"],
    enabled: enabled && useMasterAgencies,
    queryFn: fetchAdminAgencyGroupNodes,
    staleTime: 60_000,
  });

  const organogramNamesQuery = useQuery({
    queryKey: ["vehicles", "agency-assignment", "profile-organogram", currentUserId],
    enabled: enabled && !useMasterAgencies && Boolean(profileRecord),
    queryFn: () => fetchUserOrganogramDisplayNames(profileRecord!),
    staleTime: 60_000,
  });

  const profileScopes = useMemo(() => {
    if (!profileRecord) return [];
    const labels = organogramNamesQuery.data ?? mapUserDetailFields(profileRecord);
    return profileToOrgScopeOptions(profileRecord, {
      agency: labels.agency,
      department: labels.department,
      division: labels.division,
      subDivision: labels.subDivision,
    });
  }, [profileRecord, organogramNamesQuery.data]);

  const organizationOptionsQuery = useQuery({
    queryKey: [
      "vehicles",
      "agency-assignment",
      "org-options",
      currentUserId,
      profileScopes.map((scope) => orgScopeOptionKey(scope)).join("|"),
    ],
    enabled:
      enabled &&
      !useMasterAgencies &&
      (Boolean(currentUserId) || profileScopes.length > 0),
    queryFn: async () => {
      const apiScopes = currentUserId ? await fetchUserOrgScopes(currentUserId) : [];
      return resolveQuotaOrgScopeOptions(profileScopes, apiScopes);
    },
    staleTime: 60_000,
  });

  const organizationOptions = organizationOptionsQuery.data ?? [];

  const organizationAutocompleteOptions = useMemo(() => {
    if (useMasterAgencies) {
      return (masterAgenciesQuery.data ?? []).map((agency) => ({
        value: buildOrgScopeKey("agency", agency.id),
        label: agency.name,
        description: "Agency",
        searchText: [agency.name, agency.code, agency.id, "Agency"].filter(Boolean).join(" "),
      }));
    }
    return mergeQuotaOrgScopeAutocompleteOptions(profileScopes, organizationOptions);
  }, [useMasterAgencies, masterAgenciesQuery.data, profileScopes, organizationOptions]);

  const orgLabelByKey = useMemo(() => {
    const map = new Map<string, string>();
    if (useMasterAgencies) {
      for (const agency of masterAgenciesQuery.data ?? []) {
        map.set(buildOrgScopeKey("agency", agency.id), agency.name);
      }
      return map;
    }
    for (const option of organizationOptions) {
      map.set(orgScopeOptionKey(option), option.label);
    }
    for (const option of profileScopes) {
      map.set(orgScopeOptionKey(option), option.label);
    }
    return map;
  }, [useMasterAgencies, masterAgenciesQuery.data, organizationOptions, profileScopes]);

  const defaultOrganizationKey = useMemo(() => {
    if (useMasterAgencies) return "";
    if (profileRecord) {
      const labels = organogramNamesQuery.data ?? mapUserDetailFields(profileRecord);
      const mostSpecific = profileToOrgScopeOption(profileRecord, {
        agency: labels.agency,
        department: labels.department,
        division: labels.division,
        subDivision: labels.subDivision,
      });
      if (mostSpecific) return orgScopeOptionKey(mostSpecific);
    }
    const first = organizationOptions[0];
    return first ? orgScopeOptionKey(first) : "";
  }, [useMasterAgencies, profileRecord, organogramNamesQuery.data, organizationOptions]);

  const orgSelectLoading = useMasterAgencies
    ? masterAgenciesQuery.isLoading && organizationAutocompleteOptions.length === 0
    : (Boolean(profileRecord) && organogramNamesQuery.isLoading) ||
      (organizationOptionsQuery.isLoading && organizationAutocompleteOptions.length === 0);

  const optionsError = useMasterAgencies ? masterAgenciesQuery.error : organizationOptionsQuery.error;
  const optionsIsError = useMasterAgencies
    ? masterAgenciesQuery.isError
    : organizationOptionsQuery.isError;

  return {
    organizationAutocompleteOptions,
    orgLabelByKey,
    defaultOrganizationKey,
    orgSelectLoading,
    optionsError,
    optionsIsError,
    usesMasterAgencies: useMasterAgencies,
  };
}

type MasterAssignmentTiers = {
  agencyId: string;
  agencyName: string;
  agencyCode: string;
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  divisionId: string;
  divisionName: string;
  divisionCode: string;
  subDivisionId: string;
  subDivisionName: string;
};

function emptyMasterTiers(): MasterAssignmentTiers {
  return {
    agencyId: "",
    agencyName: "",
    agencyCode: "",
    departmentId: "",
    departmentName: "",
    departmentCode: "",
    divisionId: "",
    divisionName: "",
    divisionCode: "",
    subDivisionId: "",
    subDivisionName: "",
  };
}

function nodesToOptions(nodes: AdminGroupNode[]): SearchableAutocompleteOption[] {
  return nodes.map((node) => ({
    value: node.id,
    label: node.name,
    description: node.code?.trim() || undefined,
    searchText: [node.name, node.code, node.id].filter(Boolean).join(" "),
  }));
}

function withSelectedOption(
  options: SearchableAutocompleteOption[],
  id: string,
  name: string,
): SearchableAutocompleteOption[] {
  const trimmed = id.trim();
  if (!trimmed || options.some((option) => option.value === trimmed)) return options;
  return [{ value: trimmed, label: name.trim() || trimmed, searchText: name }, ...options];
}

function SuperAdminAgencyTiers({
  open,
  tiers,
  onChange,
}: {
  open: boolean;
  tiers: MasterAssignmentTiers;
  onChange: (tiers: MasterAssignmentTiers) => void;
}) {
  const [agencySearch, setAgencySearch] = useState("");
  const [departmentSearch, setDepartmentSearch] = useState("");
  const [divisionSearch, setDivisionSearch] = useState("");
  const [subDivisionSearch, setSubDivisionSearch] = useState("");

  useEffect(() => {
    setDepartmentSearch("");
  }, [tiers.agencyId]);

  useEffect(() => {
    setDivisionSearch("");
  }, [tiers.departmentId]);

  useEffect(() => {
    setSubDivisionSearch("");
  }, [tiers.divisionId]);

  const agencies = usePagedDropdown({
    queryKey: ["vehicle-agency-assignment", "master-agencies"],
    search: agencySearch,
    enabled: open,
    fetchPage: fetchAdminAgencyGroupNodesPage,
  });
  const departments = usePagedDropdown({
    queryKey: ["vehicle-agency-assignment", "departments", tiers.agencyCode, tiers.agencyId],
    search: departmentSearch,
    enabled: open && Boolean(tiers.agencyCode.trim() && tiers.agencyId.trim()),
    fetchPage: (page, pageSize, search) =>
      fetchAdminDepartmentGroupNodesPage(tiers.agencyCode, tiers.agencyId, page, pageSize, search),
  });
  const divisions = usePagedDropdown({
    queryKey: ["vehicle-agency-assignment", "divisions", tiers.departmentCode, tiers.departmentId],
    search: divisionSearch,
    enabled: open && Boolean(tiers.departmentCode.trim() && tiers.departmentId.trim()),
    fetchPage: (page, pageSize, search) =>
      fetchAdminDivisionGroupNodesPage(
        tiers.departmentCode,
        tiers.departmentId,
        page,
        pageSize,
        search,
      ),
  });
  const subDivisions = usePagedDropdown({
    queryKey: [
      "vehicle-agency-assignment",
      "sub-divisions",
      tiers.divisionCode,
      tiers.divisionId,
    ],
    search: subDivisionSearch,
    enabled: open && Boolean(tiers.divisionCode.trim() && tiers.divisionId.trim()),
    fetchPage: (page, pageSize, search) =>
      fetchAdminSubDivisionGroupNodesPage(
        tiers.divisionCode,
        tiers.divisionId,
        page,
        pageSize,
        search,
      ),
  });

  const agencyOptions = useMemo(
    () => withSelectedOption(nodesToOptions(agencies.rows), tiers.agencyId, tiers.agencyName),
    [agencies.rows, tiers.agencyId, tiers.agencyName],
  );
  const departmentOptions = useMemo(
    () =>
      withSelectedOption(nodesToOptions(departments.rows), tiers.departmentId, tiers.departmentName),
    [departments.rows, tiers.departmentId, tiers.departmentName],
  );
  const divisionOptions = useMemo(
    () => withSelectedOption(nodesToOptions(divisions.rows), tiers.divisionId, tiers.divisionName),
    [divisions.rows, tiers.divisionId, tiers.divisionName],
  );
  const subDivisionOptions = useMemo(
    () =>
      withSelectedOption(
        nodesToOptions(subDivisions.rows),
        tiers.subDivisionId,
        tiers.subDivisionName,
      ),
    [subDivisions.rows, tiers.subDivisionId, tiers.subDivisionName],
  );

  const setAgency = (agencyId: string) => {
    const node = agencies.rows.find((item) => item.id === agencyId);
    const same = agencyId === tiers.agencyId;
    onChange({
      ...emptyMasterTiers(),
      agencyId,
      agencyName: node?.name ?? (same ? tiers.agencyName : ""),
      agencyCode: node?.code?.trim() ?? (same ? tiers.agencyCode : ""),
    });
  };

  const setDepartment = (departmentId: string) => {
    const node = departments.rows.find((item) => item.id === departmentId);
    const same = departmentId === tiers.departmentId;
    onChange({
      ...tiers,
      departmentId,
      departmentName: node?.name ?? (same ? tiers.departmentName : ""),
      departmentCode: node?.code?.trim() ?? (same ? tiers.departmentCode : ""),
      divisionId: "",
      divisionName: "",
      divisionCode: "",
      subDivisionId: "",
      subDivisionName: "",
    });
  };

  const setDivision = (divisionId: string) => {
    const node = divisions.rows.find((item) => item.id === divisionId);
    const same = divisionId === tiers.divisionId;
    onChange({
      ...tiers,
      divisionId,
      divisionName: node?.name ?? (same ? tiers.divisionName : ""),
      divisionCode: node?.code?.trim() ?? (same ? tiers.divisionCode : ""),
      subDivisionId: "",
      subDivisionName: "",
    });
  };

  const setSubDivision = (subDivisionId: string) => {
    const node = subDivisions.rows.find((item) => item.id === subDivisionId);
    const same = subDivisionId === tiers.subDivisionId;
    onChange({
      ...tiers,
      subDivisionId,
      subDivisionName: node?.name ?? (same ? tiers.subDivisionName : ""),
    });
  };

  const tierError = agencies.isError
    ? "Could not load agencies."
    : departments.isError
      ? "Could not load departments."
      : divisions.isError
        ? "Could not load divisions."
        : subDivisions.isError
          ? "Could not load sub divisions."
          : tiers.agencyId.trim() && !tiers.agencyCode.trim()
            ? "This agency has no master code, so its departments cannot be loaded."
            : null;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <MasterTierField
        id="assign-agency"
        label="Agency"
        placeholder="Search and select agency"
        options={agencyOptions}
        value={tiers.agencyId}
        loading={agencies.isLoading}
        hasMore={agencies.hasMore}
        loadingMore={agencies.isFetchingNextPage}
        onLoadMore={agencies.fetchNextPage}
        onQueryChange={setAgencySearch}
        emptyMessage="No agencies found."
        onValueChange={setAgency}
      />
      <MasterTierField
        id="assign-department"
        label="Department"
        placeholder={tiers.agencyId ? "Search department" : "Select agency first"}
        options={departmentOptions}
        value={tiers.departmentId}
        disabled={!tiers.agencyId}
        loading={departments.isLoading}
        hasMore={departments.hasMore}
        loadingMore={departments.isFetchingNextPage}
        onLoadMore={departments.fetchNextPage}
        onQueryChange={setDepartmentSearch}
        emptyMessage={tiers.agencyId ? "No departments found." : "Select an agency first."}
        onValueChange={setDepartment}
        clearable
      />
      <MasterTierField
        id="assign-division"
        label="Division"
        placeholder={tiers.departmentId ? "Search division" : "Select department first"}
        options={divisionOptions}
        value={tiers.divisionId}
        disabled={!tiers.departmentId}
        loading={divisions.isLoading}
        hasMore={divisions.hasMore}
        loadingMore={divisions.isFetchingNextPage}
        onLoadMore={divisions.fetchNextPage}
        onQueryChange={setDivisionSearch}
        emptyMessage={tiers.departmentId ? "No divisions found." : "Select a department first."}
        onValueChange={setDivision}
        clearable
      />
      <MasterTierField
        id="assign-sub-division"
        label="Sub division"
        placeholder={tiers.divisionId ? "Search sub division" : "Select division first"}
        options={subDivisionOptions}
        value={tiers.subDivisionId}
        disabled={!tiers.divisionId}
        loading={subDivisions.isLoading}
        hasMore={subDivisions.hasMore}
        loadingMore={subDivisions.isFetchingNextPage}
        onLoadMore={subDivisions.fetchNextPage}
        onQueryChange={setSubDivisionSearch}
        emptyMessage={tiers.divisionId ? "No sub divisions found." : "Select a division first."}
        onValueChange={setSubDivision}
        clearable
        side="top"
      />
      {tierError ? <p className="text-sm text-[var(--fms-error-text)]">{tierError}</p> : null}
    </div>
  );
}

function MasterTierField({
  id,
  label,
  placeholder,
  options,
  value,
  disabled = false,
  loading = false,
  hasMore = false,
  loadingMore = false,
  emptyMessage,
  clearable = false,
  side = "bottom",
  onValueChange,
  onQueryChange,
  onLoadMore,
}: {
  id: string;
  label: string;
  placeholder: string;
  options: SearchableAutocompleteOption[];
  value: string;
  disabled?: boolean;
  loading?: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  emptyMessage: string;
  clearable?: boolean;
  side?: "top" | "bottom";
  onValueChange: (value: string) => void;
  onQueryChange: (query: string) => void;
  onLoadMore?: () => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <SearchableAutocomplete
        id={id}
        value={value}
        onChange={onValueChange}
        options={options}
        disabled={disabled}
        loading={loading}
        hasMore={hasMore}
        loadingMore={loadingMore}
        onLoadMore={onLoadMore}
        onQueryChange={onQueryChange}
        remoteSearch
        clearable={clearable}
        placeholder={loading ? "Loading…" : placeholder}
        searchPlaceholder="Type to search…"
        emptyMessage={emptyMessage}
        side={side}
      />
    </div>
  );
}

export type VehicleAgencyAssignmentDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string | null;
  /** When set, the form is prefilled and submit issues PUT for this assignment id. */
  editingAssignment?: {
    id: string;
    entityType: AssignmentEntityType;
    entityId: string;
  } | null;
};

export function VehicleAgencyAssignmentDialog({
  open,
  onOpenChange,
  vehicleId,
  editingAssignment = null,
}: VehicleAgencyAssignmentDialogProps) {
  const queryClient = useQueryClient();
  const [organizationKey, setOrganizationKey] = useState("");
  const [masterTiers, setMasterTiers] = useState<MasterAssignmentTiers>(emptyMasterTiers);

  const {
    organizationAutocompleteOptions,
    defaultOrganizationKey,
    orgSelectLoading,
    optionsError,
    optionsIsError,
    usesMasterAgencies,
  } = useAgencyAssignmentOrgOptions(open);

  useEffect(() => {
    if (!open) {
      setOrganizationKey("");
      setMasterTiers(emptyMasterTiers());
      return;
    }

    if (editingAssignment) {
      setOrganizationKey(
        orgScopeKeyFromAssignment(
          editingAssignment.entityType,
          editingAssignment.entityId,
        ),
      );
      return;
    }

    setOrganizationKey(defaultOrganizationKey);
    setMasterTiers(emptyMasterTiers());
  }, [
    open,
    editingAssignment?.id,
    editingAssignment?.entityType,
    editingAssignment?.entityId,
    defaultOrganizationKey,
  ]);

  const isEdit = Boolean(editingAssignment?.id);

  const saveMutation = useMutation({
    mutationFn: async (body: VehicleAgencyAssignmentBody) => {
      if (editingAssignment?.id) {
        return putVehicleAgencyAssignment(editingAssignment.id, body);
      }
      return postVehicleAgencyAssignment(body);
    },
    onSuccess: (_, body) => {
      showSuccessToast(
        isEdit ? "Assignment updated" : "Agency assignment saved",
      );
      void queryClient.invalidateQueries({ queryKey: ["vehicles", "list"] });
      void queryClient.invalidateQueries({
        queryKey: ["vehicles", "agency-assignments", body.vehicle_id],
      });
      onOpenChange(false);
    },
    onError: (err) => {
      showErrorToast(err, "Assignment failed");
    },
  });

  const resolved = usesMasterAgencies
    ? vehicleId
      ? resolveAssignmentPayload(
          {
            agencyId: masterTiers.agencyId,
            departmentId: masterTiers.departmentId,
            divisionId: masterTiers.divisionId,
            subDivisionId: masterTiers.subDivisionId,
          },
          vehicleId,
        )
      : null
    : vehicleId && organizationKey
      ? resolveAssignmentPayloadFromOrgScopeKey(organizationKey, vehicleId)
      : null;

  const canSubmit =
    Boolean(resolved) &&
    !saveMutation.isPending &&
    (usesMasterAgencies || !orgSelectLoading) &&
    Boolean(vehicleId?.trim());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg gap-4 overflow-visible px-6">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Edit agency assignment" : "Assign agency"}
          </DialogTitle>
          <DialogDescription>
            {usesMasterAgencies
              ? "Select an agency, then a department, division, or sub division if needed. The assignment sends only the lowest level you select."
              : "Choose the organogram level for this vehicle. The assignment uses the most specific organization you select (for example, if you pick a division, that division is sent—not the agency)."}
          </DialogDescription>
        </DialogHeader>

        {usesMasterAgencies ? (
          <SuperAdminAgencyTiers open={open} tiers={masterTiers} onChange={setMasterTiers} />
        ) : (
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <div className="space-y-2">
            <Label htmlFor="assign-organization">Organization</Label>
            <SearchableAutocomplete
              id="assign-organization"
              value={organizationKey}
              onChange={setOrganizationKey}
              options={organizationAutocompleteOptions}
              loading={orgSelectLoading}
              disabled={
                !orgSelectLoading && organizationAutocompleteOptions.length === 0
              }
              placeholder={
                orgSelectLoading
                  ? "Loading organizations…"
                  : organizationAutocompleteOptions.length === 0
                    ? "No organizations available"
                    : "Search and select organization"
              }
              searchPlaceholder="Type to search…"
              emptyMessage="No organizations found."
              side="top"
            />
          </div>
        </div>
        )}

        {!usesMasterAgencies && optionsIsError ? (
          <p className="text-sm text-[var(--fms-error-text)]">
            {optionsError instanceof Error
              ? optionsError.message
              : "Could not load organization options."}
          </p>
        ) : null}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!canSubmit}
            onClick={() => {
              if (!resolved) return;
              saveMutation.mutate(resolved);
            }}
          >
            {saveMutation.isPending
              ? "Saving…"
              : isEdit
                ? "Save changes"
                : "Confirm assignment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Route: `/vehicle/list/:vehicleId/agency-assignments`. Lists assignments, or Assign to open the dialog.
 */
export function VehicleAgencyMapping() {
  const { vehicleId: vehicleIdParam } = useParams<{ vehicleId: string }>();
  const vehicleId = vehicleIdParam?.trim() ?? "";
  const crud = useRouteCrudPermissions("/vehicle/list");

  const [dialogOpen, setDialogOpen] = useState(false);

  const { orgLabelByKey } = useAgencyAssignmentOrgOptions(
    Boolean(vehicleId) && crud.isResolved && crud.canRead,
  );

  const assignmentsQuery = useQuery({
    queryKey: ["vehicles", "agency-assignments", vehicleId],
    queryFn: () => fetchVehicleAgencyAssignments(vehicleId),
    enabled: Boolean(vehicleId) && crud.isResolved && crud.canRead,
    staleTime: 30_000,
  });

  const listError = assignmentsQuery.isError
    ? assignmentsQuery.error instanceof Error
      ? assignmentsQuery.error.message
      : "Could not load assignments."
    : null;

  const openCreate = () => {
    setDialogOpen(true);
  };

  return (
    <section className="space-y-5">
      <BackToListButton to={`/vehicle/list/${encodeURIComponent(vehicleId)}`} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader
          title="Agency assignments"
          subtitle="View agency assignments for this vehicle, or add a new one."
        />
        {crud.canCreate ? (
          <Button
            type="button"
            className="w-full sm:w-auto"
            onClick={openCreate}
          >
            <Plus className="mr-1 h-4 w-4" />
            Assign
          </Button>
        ) : null}
      </div>

      {!vehicleId ? (
        <p className="text-sm text-[var(--fms-error-text)]">
          Missing vehicle id in the URL.
        </p>
      ) : null}

      <Card className="rounded-xl border border-[var(--fms-strokes)] bg-white p-2 sm:p-4">
        <CardContent className="space-y-4 p-0">
          {listError ? (
            <p className="text-sm text-[var(--fms-error-text)]">{listError}</p>
          ) : null}

          <div className="hidden overflow-hidden rounded-lg border border-[var(--fms-strokes)] md:block">
            <table className="w-full text-sm">
              <thead className="bg-[#f6f6f7] text-[var(--fms-text-header)]">
                <tr>
                  <th className="w-16 px-4 py-3 text-left font-semibold">Sl.No</th>
                  <th className="px-4 py-3 text-left font-semibold">
                    Assigned to
                  </th>
                  <th className="px-4 py-3 text-left font-semibold">Level</th>
                  <th className="px-4 py-3 text-left font-semibold">Current Agency</th>
                  <th className="px-4 py-3 text-left font-semibold">
                    Original Agency
                  </th>
                </tr>
              </thead>
              <tbody>
                {crud.isResolved && !crud.canRead ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={5}
                      className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                    >
                      You do not have permission to view this data.
                    </td>
                  </tr>
                ) : assignmentsQuery.isLoading ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={5}
                      className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                    >
                      Loading assignments…
                    </td>
                  </tr>
                ) : (assignmentsQuery.data ?? []).length === 0 ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={5}
                      className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                    >
                      No agency assignments yet. Use Assign to add one.
                    </td>
                  </tr>
                ) : (
                  (assignmentsQuery.data ?? []).map((row, index) => (
                    <tr
                      key={row.id}
                      className="border-t border-[var(--fms-strokes)]"
                    >
                      <td className="px-4 py-3 tabular-nums text-[var(--fms-text-subheading)]">
                        {index + 1}
                      </td>
                      <td className="px-4 py-3">
                        {resolveAssignmentDisplayName(row, orgLabelByKey)}
                      </td>
                      <td className="px-4 py-3">
                        {formatEntityTypeLabel(row.entityType)}
                      </td>
                      <td className="px-4 py-3">{yesNoBadge(row.active)}</td>
                      <td className="px-4 py-3">
                        {yesNoBadge(row.is_original_agency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 md:hidden">
            {assignmentsQuery.isLoading ? (
              <p className="text-sm text-[var(--fms-text-subheading)]">
                Loading assignments…
              </p>
            ) : (assignmentsQuery.data ?? []).length === 0 ? (
              <p className="text-sm text-[var(--fms-text-subheading)]">
                No agency assignments yet. Use Assign to add one.
              </p>
            ) : (
              (assignmentsQuery.data ?? []).map((row) => (
                <div
                  key={row.id}
                  className="rounded-lg border border-[var(--fms-strokes)] bg-[#fafafa] p-3"
                >
                  <p className="font-medium text-[var(--fms-text-header)]">
                    {resolveAssignmentDisplayName(row, orgLabelByKey)}
                  </p>
                  <p className="text-xs text-[var(--fms-text-subheading)]">
                    {formatEntityTypeLabel(row.entityType)}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
                    <span className="text-[var(--fms-text-subheading)]">
                      Active: {yesNoBadge(row.active)}
                    </span>
                    <span className="text-[var(--fms-text-subheading)]">
                      Original agency: {yesNoBadge(row.is_original_agency)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      <VehicleAgencyAssignmentDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        vehicleId={vehicleId || null}
      />
    </section>
  );
}
