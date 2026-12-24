// Lists vehicles from GET `/vehicles` with search; detail opens `/vehicle/list/:vehicleId`.
import { Plus, RefreshCw, Search, Fuel, MapPinSearch } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ReportOrgFilters } from "@/features/reports/components/ReportCommonFilters";
import {
  EMPTY_REPORT_ORG_FILTER,
  type ReportOrgFilterValues,
} from "@/features/reports/lib/report-common-filters";
import { VehiclePositionDialog } from "@/features/vehicles/components/gps/VehiclePositionDialog";
import { VehicleAgencyAssignmentDialog } from "@/features/vehicles/pages/VehicleAgencyMapping";
import {
  canViewFleetGpsMap,
  hasGpsDevice,
} from "@/features/vehicles/lib/vehicle-gps-api";
import {
  assignVehicleQuotaInitial,
  fetchVehicleSyncStatus,
  fetchVehiclesPage,
  isVehicleSyncCompleted,
  isVehicleSyncFailed,
  isVehicleSyncInProgress,
  isVehicleSyncTerminalStatus,
  syncVehicles,
  VEHICLE_SYNC_JOB_STORAGE_KEY,
  VEHICLE_SYNC_REFRESHED_JOB_STORAGE_KEY,
  type VehicleListRow,
} from "@/features/vehicles/lib/vehicles-api";
import { cn } from "@/lib/utils";
import { apiDelete } from "@/services/apiClient";
import { DeleteDialog } from "@/shared/components/DeleteDialog";
import {
  ListPanelMessage,
  MobileListCard,
  MobileListField,
} from "@/shared/components/MobileListCard";
import { PageHeader } from "@/shared/components/PageHeader";
import { TablePagination } from "@/shared/components/TablePagination";
import {
  DeleteRowActionButton,
  DetailRowActionButton,
  EditRowActionButton,
  rowActionsContainerClassName,
} from "@/shared/components/TableRowActionButtons";
import { useAccessControl } from "@/shared/hooks/useAccessControl";
import { useListQueryState, withListReturnTo } from "@/shared/hooks/useListQueryState";
import { roleMatches } from "@/shared/lib/designated-mto-access";
import { useRouteCrudPermissions } from "@/shared/hooks/useRouteCrudPermissions";
import { showErrorToast, showSuccessToast } from "@/shared/lib/toast";

export function VehicleManagementPage() {
  const crud = useRouteCrudPermissions("/vehicle/list");
  const { role, apiRoleName } = useAccessControl();
  const isSuperAdmin = role === "fms-super-admin";
  const isSuperAdminRole =
    roleMatches(role, "fms-super-admin") ||
    roleMatches(apiRoleName, "fms-super-admin");
  const isMto =
    roleMatches(role, "fms-mto") || roleMatches(apiRoleName, "fms-mto");
  const canSyncVehicles = isSuperAdmin || isMto;
  const canFilterVehiclesByOrg =
    roleMatches(role, "fms-super-admin") ||
    roleMatches(apiRoleName, "fms-super-admin") ||
    roleMatches(role, "fms-highest-admin") ||
    roleMatches(apiRoleName, "fms-highest-admin");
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
  const org: ReportOrgFilterValues = {
    ...EMPTY_REPORT_ORG_FILTER,
    agencyId: getFilter("agency"),
    agencyCode: getFilter("agency_code"),
    departmentId: getFilter("department"),
    departmentCode: getFilter("department_code"),
    divisionId: getFilter("division"),
    divisionCode: getFilter("division_code"),
    subDivisionId: getFilter("subdivision"),
  };
  const agencyMapped = getFilter("agency_mapped", "true") !== "false";
  const [mappingVehicleId, setMappingVehicleId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(
    null,
  );
  const [assignQuotaOpen, setAssignQuotaOpen] = useState(false);
  const [assignQuotaVehicle, setAssignQuotaVehicle] =
    useState<VehicleListRow | null>(null);
  const [assignQuotaAmount, setAssignQuotaAmount] = useState("");
  const [trackedVehicle, setTrackedVehicle] = useState<VehicleListRow | null>(
    null,
  );
  const [syncJobId, setSyncJobId] = useState<string | null>(null);
  const sawSyncInProgressRef = useRef(false);

  useEffect(() => {
    clearStoredVehicleSyncJobId();
  }, []);
  const vehiclesQuery = useQuery({
    queryKey: [
      "vehicles",
      "list",
      search,
      page,
      pageSize,
      canFilterVehiclesByOrg ? org.agencyId : "",
      canFilterVehiclesByOrg ? org.departmentId : "",
      canFilterVehiclesByOrg ? org.divisionId : "",
      canFilterVehiclesByOrg ? org.subDivisionId : "",
      isSuperAdminRole ? agencyMapped : "",
    ],
    queryFn: () =>
      fetchVehiclesPage(
        search,
        page,
        pageSize,
        canFilterVehiclesByOrg || isSuperAdminRole
          ? {
              ...(canFilterVehiclesByOrg
                ? {
                    agencyId: org.agencyId,
                    departmentId: org.departmentId,
                    divisionId: org.divisionId,
                    subDivisionId: org.subDivisionId,
                  }
                : {}),
              ...(isSuperAdminRole ? { agencyMapped } : {}),
            }
          : undefined,
      ),
    enabled: crud.isResolved && crud.canRead,
    staleTime: 30_000,
  });

  const assignQuotaMutation = useMutation({
    mutationFn: ({
      vehicleId,
      fuelQuotaBalance,
    }: {
      vehicleId: string;
      fuelQuotaBalance: number;
    }) => assignVehicleQuotaInitial(vehicleId, fuelQuotaBalance),
    onSuccess: () => {
      showSuccessToast("Fuel quota assigned");
      void queryClient.invalidateQueries({ queryKey: ["vehicles", "list"] });
      setAssignQuotaOpen(false);
      setAssignQuotaVehicle(null);
      setAssignQuotaAmount("");
    },
    onError: (err) => {
      showErrorToast(err, "Could not assign fuel quota");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiDelete<unknown>(`/vehicles/${encodeURIComponent(id)}`),
    onSuccess: () => {
      showSuccessToast("Vehicle deleted");
      void queryClient.invalidateQueries({ queryKey: ["vehicles", "list"] });
      setSelectedVehicleId(null);
    },
    onError: (err) => {
      showErrorToast(err, "Delete failed");
    },
  });

  const syncMutation = useMutation({
    mutationFn: syncVehicles,
    onSuccess: (job) => {
      if (isVehicleSyncCompleted(job.status)) {
        refreshVehicleListForCompletedSync(job.job_id, queryClient);
        showSuccessToast("Vehicles synced successfully");
        clearStoredVehicleSyncJobId();
        setSyncJobId(null);
        return;
      }
      if (isVehicleSyncFailed(job.status)) {
        showErrorToast("Vehicle sync failed", {
          description: job.error ?? undefined,
        });
        clearStoredVehicleSyncJobId();
        setSyncJobId(null);
        return;
      }
      storeVehicleSyncJobId(job.job_id);
      setSyncJobId(job.job_id);
      sawSyncInProgressRef.current = true;
    },
    onError: (err) => {
      showErrorToast(err, "Could not sync vehicles");
    },
  });

  const syncStatusQuery = useQuery({
    queryKey: ["vehicles", "sync", syncJobId],
    queryFn: () => fetchVehicleSyncStatus(syncJobId ?? ""),
    enabled: canSyncVehicles && Boolean(syncJobId),
    retry: 1,
    refetchIntervalInBackground: true,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status && isVehicleSyncTerminalStatus(status)) return false;
      return 5_000;
    },
  });

  const syncStatus =
    syncStatusQuery.data?.job_id === syncJobId
      ? syncStatusQuery.data.status
      : syncMutation.data?.job_id === syncJobId
        ? syncMutation.data.status
        : null;

  useEffect(() => {
    if (!syncJobId || !syncStatus) return;
    if (!isVehicleSyncTerminalStatus(syncStatus)) {
      sawSyncInProgressRef.current = true;
      return;
    }
    if (isVehicleSyncCompleted(syncStatus)) {
      const refreshedNow = refreshVehicleListForCompletedSync(
        syncJobId,
        queryClient,
      );
      if (refreshedNow && sawSyncInProgressRef.current) {
        showSuccessToast("Vehicles synced successfully");
      }
    } else if (sawSyncInProgressRef.current) {
      showErrorToast("Vehicle sync failed", {
        description: syncStatusQuery.data?.error ?? undefined,
      });
    }
    sawSyncInProgressRef.current = false;
    clearStoredVehicleSyncJobId();
    setSyncJobId(null);
  }, [queryClient, syncJobId, syncStatus, syncStatusQuery.data?.error]);

  const syncInProgress =
    syncMutation.isPending || isVehicleSyncInProgress(syncStatus);
  const syncStatusUnknown =
    Boolean(syncJobId) && !syncStatus && syncStatusQuery.isFetching;
  const syncStatusLabel =
    isVehicleSyncCompleted(syncStatus) || isVehicleSyncFailed(syncStatus)
      ? null
      : syncStatusQuery.isError
      ? "Status unavailable"
      : syncStatusUnknown
        ? "Checking…"
        : syncStatus
          ? formatVehicleSyncStatus(syncStatus)
          : null;

  const vehicles = useMemo(
    () => vehiclesQuery.data?.rows ?? [],
    [vehiclesQuery.data?.rows],
  );
  const totalCount = vehiclesQuery.data?.totalCount ?? vehicles.length;
  const effectivePageSize = vehiclesQuery.data?.effectivePageSize ?? pageSize;
  const totalPages =
    vehiclesQuery.data?.totalPages ??
    Math.max(1, Math.ceil(totalCount / Math.max(1, effectivePageSize)));
  const serialBase = (page - 1) * effectivePageSize;

  const askDelete = (id: string) => {
    if (!crud.canDelete) return;
    setSelectedVehicleId(id);
    setDeleteOpen(true);
  };

  const confirmDelete = () => {
    if (!crud.canDelete || selectedVehicleId === null) return;
    deleteMutation.mutate(selectedVehicleId);
  };

  const openAssignQuota = (vehicle: VehicleListRow) => {
    setAssignQuotaVehicle(vehicle);
    setAssignQuotaAmount("");
    setAssignQuotaOpen(true);
  };

  const closeAssignQuota = () => {
    setAssignQuotaOpen(false);
    setAssignQuotaVehicle(null);
    setAssignQuotaAmount("");
  };

  const submitAssignQuota = (event: FormEvent) => {
    event.preventDefault();
    if (!assignQuotaVehicle || !crud.canUpdate) return;
    const amount = Number(assignQuotaAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showErrorToast("Enter a valid fuel quota amount");
      return;
    }
    assignQuotaMutation.mutate({
      vehicleId: assignQuotaVehicle.id,
      fuelQuotaBalance: amount,
    });
  };

  const listLoading = crud.canRead && vehiclesQuery.isPending;

  const listError = vehiclesQuery.isError
    ? vehiclesQuery.error instanceof Error
      ? vehiclesQuery.error.message
      : "Could not load vehicles."
    : null;

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader
          title="Vehicle"
          subtitle="Manage vehicle records and configurations"
        />
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          {canViewFleetGpsMap(role) ? (
            <Button asChild variant="outline" className="w-full sm:w-auto">
              <Link to="/vehicle/fleet-map" state={withListReturnTo(returnTo)}>
                <MapPinSearch className="mr-1 h-4 w-4" />
                Fleet map
              </Link>
            </Button>
          ) : null}
          {canSyncVehicles ? (
            <>
              {syncStatusLabel ? (
                <span
                  aria-live="polite"
                  className={cn(
                    "inline-flex items-center justify-center self-center rounded-full px-2.5 py-1 text-xs font-medium",
                    vehicleSyncStatusBadgeClass(
                      syncStatusQuery.isError ? "error" : syncStatus,
                    ),
                  )}
                >
                  {syncStatusLabel}
                </span>
              ) : null}
              <Button
                type="button"
                className="w-full sm:w-auto"
                disabled={syncInProgress || syncStatusUnknown}
                onClick={() => syncMutation.mutate()}
              >
                <RefreshCw
                  className={cn(
                    "mr-1 h-4 w-4",
                    syncInProgress && "animate-spin",
                  )}
                />
                {syncInProgress ? "Syncing…" : "Sync Vehicle"}
              </Button>
            </>
          ) : null}
          {!isSuperAdmin && crud.canCreate ? (
            <Button asChild className="w-full sm:w-auto">
              <Link to="/vehicle/add" state={withListReturnTo(returnTo)}>
                <Plus className="mr-1 h-4 w-4" />
                Add New
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <Card className="rounded-xl border border-[var(--fms-strokes)] bg-white p-2 sm:p-4">
        <CardContent className="space-y-4 p-0">
          {crud.canRead && canFilterVehiclesByOrg ? (
            <ReportOrgFilters
              org={org}
              onOrgChange={(next) => {
                const merged = { ...org, ...next };
                setFilters({
                  agency: { value: merged.agencyId },
                  agency_code: { value: merged.agencyCode },
                  department: { value: merged.departmentId },
                  department_code: { value: merged.departmentCode },
                  division: { value: merged.divisionId },
                  division_code: { value: merged.divisionCode },
                  subdivision: { value: merged.subDivisionId },
                });
              }}
            />
          ) : null}
          <div
            className={cn(
              "flex flex-col gap-3 sm:flex-row sm:items-center",
              isSuperAdminRole ? "sm:justify-between" : "sm:justify-end",
            )}
          >
            {isSuperAdminRole ? (
              <div className="flex items-center gap-2">
                <Switch
                  id="vehicle-agency-mapped"
                  checked={agencyMapped}
                  onCheckedChange={(checked) => {
                    setFilter("agency_mapped", checked ? "true" : "false", "true");
                  }}
                />
                <Label htmlFor="vehicle-agency-mapped" className="text-sm font-medium">
                  {agencyMapped ? "Agency mapped" : "No agency mapped"}
                </Label>
              </div>
            ) : null}
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--fms-text-subheading)]" />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                }}
                placeholder="Search by vehicle name"
                className="pl-9"
              />
            </div>
          </div>

          {listError ? (
            <p className="text-sm text-[var(--fms-error-text)]">{listError}</p>
          ) : null}

          <div className="hidden w-full min-w-0 overflow-x-auto rounded-lg border border-[var(--fms-strokes)] md:block">
            <table className="w-max min-w-full text-sm">
              <thead className="bg-[#f6f6f7] text-[var(--fms-text-header)]">
                <tr>
                  <th className="w-16 px-4 py-3 text-left font-semibold">Sl.No</th>
                  <th className="px-4 py-3 text-left font-semibold">
                    Vehicle Number
                  </th>
                  <th className="px-4 py-3 text-left font-semibold">
                    Make & Model
                  </th>
                  <th className="px-4 py-3 text-left font-semibold">Status</th>
                  <th className="px-4 py-3 text-left font-semibold">
                    Movement Status
                  </th>
                  <th className="px-4 py-3 text-left font-semibold">Color</th>
                  <th className="px-4 py-3 text-left font-semibold">Agency</th>
                  <th className="px-4 py-3 text-center font-semibold">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {crud.isResolved && !crud.canRead ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={8}
                      className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                    >
                      You do not have permission to view this data.
                    </td>
                  </tr>
                ) : listLoading ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={8}
                      className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                    >
                      Loading vehicles…
                    </td>
                  </tr>
                ) : vehicles.length === 0 ? (
                  <tr className="border-t border-[var(--fms-strokes)]">
                    <td
                      colSpan={8}
                      className="px-4 py-6 text-center text-[var(--fms-text-subheading)]"
                    >
                      No vehicles found.
                    </td>
                  </tr>
                ) : (
                  vehicles.map((vehicle, index) => (
                    <VehicleTableRow
                      key={vehicle.id}
                      serialNo={serialBase + index + 1}
                      vehicle={vehicle}
                      crud={crud}
                      showAgencyMapping={isSuperAdminRole && !agencyMapped}
                      onMapAgency={setMappingVehicleId}
                      onAskDelete={askDelete}
                      onAssignQuota={openAssignQuota}
                      onLocate={setTrackedVehicle}
                      deleteBusy={deleteMutation.isPending}
                      assignQuotaBusy={assignQuotaMutation.isPending}
                      returnTo={returnTo}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 md:hidden">
            {crud.isResolved && !crud.canRead ? (
              <ListPanelMessage>
                You do not have permission to view this data.
              </ListPanelMessage>
            ) : listLoading ? (
              <ListPanelMessage>Loading vehicles…</ListPanelMessage>
            ) : listError ? (
              <ListPanelMessage tone="error">{listError}</ListPanelMessage>
            ) : vehicles.length === 0 ? (
              <ListPanelMessage>No vehicles found.</ListPanelMessage>
            ) : (
              vehicles.map((vehicle, index) => (
                <VehicleMobileCard
                  key={vehicle.id}
                  serialNo={serialBase + index + 1}
                  vehicle={vehicle}
                  crud={crud}
                  showAgencyMapping={isSuperAdminRole && !agencyMapped}
                  onMapAgency={setMappingVehicleId}
                  onAskDelete={askDelete}
                  onAssignQuota={openAssignQuota}
                  onLocate={setTrackedVehicle}
                  deleteBusy={deleteMutation.isPending}
                  assignQuotaBusy={assignQuotaMutation.isPending}
                  returnTo={returnTo}
                />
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
        open={deleteOpen}
        onOpenChange={(open) => {
          setDeleteOpen(open);
          if (!open) setSelectedVehicleId(null);
        }}
        onConfirm={confirmDelete}
        title="Delete Vehicle"
        description="Are you sure you want to delete this vehicle? This action cannot be undone."
      />

      <Dialog
        open={assignQuotaOpen}
        onOpenChange={(open) => {
          if (!open) closeAssignQuota();
          else setAssignQuotaOpen(true);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Assign the Quota initials</DialogTitle>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submitAssignQuota}>
            <p className="text-sm text-[var(--fms-text-subheading)]">
              {assignQuotaVehicle
                ? `Set the initial fuel quota for ${assignQuotaVehicle.registration_number}.`
                : null}
            </p>
            <div className="space-y-2">
              <Label htmlFor="assign-quota-amount">Fuel quota balance</Label>
              <Input
                id="assign-quota-amount"
                type="number"
                min={0}
                step="0.01"
                value={assignQuotaAmount}
                onChange={(event) => setAssignQuotaAmount(event.target.value)}
                placeholder="e.g. 500"
                disabled={assignQuotaMutation.isPending}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={closeAssignQuota}
                disabled={assignQuotaMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  !crud.canUpdate ||
                  assignQuotaMutation.isPending ||
                  !assignQuotaAmount.trim()
                }
              >
                {assignQuotaMutation.isPending ? "Saving…" : "Assign quota"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <VehiclePositionDialog
        vehicle={trackedVehicle}
        onClose={() => setTrackedVehicle(null)}
      />

      <VehicleAgencyAssignmentDialog
        open={Boolean(mappingVehicleId)}
        onOpenChange={(open) => {
          if (!open) setMappingVehicleId(null);
        }}
        vehicleId={mappingVehicleId}
      />
    </section>
  );
}

function clearStoredVehicleSyncJobId() {
  try {
    localStorage.removeItem(VEHICLE_SYNC_JOB_STORAGE_KEY);
  } catch {
    // Polling already stops when the in-memory job id is cleared.
  }
}

function storeVehicleSyncJobId(jobId: string) {
  try {
    localStorage.setItem(VEHICLE_SYNC_JOB_STORAGE_KEY, jobId);
    if (localStorage.getItem(VEHICLE_SYNC_REFRESHED_JOB_STORAGE_KEY) !== jobId) {
      localStorage.removeItem(VEHICLE_SYNC_REFRESHED_JOB_STORAGE_KEY);
    }
  } catch {
    // Status polling still runs for this visit if storage is unavailable.
  }
}

/** Refreshes the vehicle list once per completed job. Returns true the first time. */
function refreshVehicleListForCompletedSync(
  jobId: string,
  queryClient: ReturnType<typeof useQueryClient>,
): boolean {
  try {
    if (localStorage.getItem(VEHICLE_SYNC_REFRESHED_JOB_STORAGE_KEY) === jobId) {
      return false;
    }
    localStorage.setItem(VEHICLE_SYNC_REFRESHED_JOB_STORAGE_KEY, jobId);
  } catch {
    // Still refresh the list when storage cannot record that this job was applied.
  }
  void queryClient.invalidateQueries({ queryKey: ["vehicles", "list"] });
  return true;
}

function formatVehicleSyncStatus(status: string): string {
  const normalized = status.trim().toLowerCase();
  if (isVehicleSyncCompleted(normalized)) return "Completed";
  if (normalized === "failed" || normalized === "error") return "Failed";
  if (normalized === "cancelled" || normalized === "canceled") return "Cancelled";
  if (
    normalized === "running" ||
    normalized === "in_progress" ||
    normalized === "processing"
  ) {
    return "Running";
  }
  if (normalized === "pending" || normalized === "queued") return "Pending";
  return status
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function vehicleSyncStatusBadgeClass(status: string | null) {
  if (isVehicleSyncCompleted(status)) {
    return "bg-[var(--fms-success-fill)] text-[var(--fms-success-text)]";
  }
  if (isVehicleSyncFailed(status) || status === "error") {
    return "bg-[#ffe4e6] text-[var(--fms-error-text)]";
  }
  return "bg-[var(--fms-warning-fill)] text-[#9f7b00]";
}

function vehicleStatusBadgeClass(status: string) {
  return status.toLowerCase() === "active"
    ? "rounded-full bg-[#d7f8e8] px-2 py-1 text-xs text-[#0f8e5c]"
    : "rounded-full bg-[#fff4cc] px-2 py-1 text-xs text-[#9f7b00]";
}

function VehicleMobileCard({
  serialNo,
  vehicle,
  crud,
  showAgencyMapping,
  onMapAgency,
  onAskDelete,
  onAssignQuota,
  onLocate,
  deleteBusy,
  assignQuotaBusy,
  returnTo,
}: {
  serialNo: number;
  vehicle: VehicleListRow;
  crud: ReturnType<typeof useRouteCrudPermissions>;
  showAgencyMapping: boolean;
  onMapAgency: (vehicleId: string) => void;
  onAskDelete: (id: string) => void;
  onAssignQuota: (vehicle: VehicleListRow) => void;
  onLocate: (vehicle: VehicleListRow) => void;
  deleteBusy: boolean;
  assignQuotaBusy: boolean;
  returnTo: string;
}) {
  const navigate = useNavigate();
  const needsQuotaInitial =
    vehicle.quota_initialized === false && vehicle.fuel_quota_applicable;

  return (
    <MobileListCard>
      <div className="flex items-start justify-between gap-2">
        <MobileListField label="Sl.No">{serialNo}</MobileListField>
        {needsQuotaInitial ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={cn(
                  "h-7 w-7 shrink-0 cursor-pointer rounded-lg border bg-[var(--fms-warning-fill)] p-0 shadow-none hover:brightness-[0.98] [&_svg]:size-3.5 disabled:animate-none",
                  "fms-quota-blink",
                )}
                disabled={!crud.canUpdate || assignQuotaBusy}
                onClick={() => onAssignQuota(vehicle)}
              >
                <Fuel aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              There is no vehicle quota assigned. Click to Assign.
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      <MobileListField label="Vehicle Number">
        {vehicle.registration_number}
      </MobileListField>
      <MobileListField label="Make & Model">{vehicle.makeModel}</MobileListField>
      <p className="text-sm text-[var(--fms-text-subheading)]">
        <span className="font-medium text-[var(--fms-text-header)]">
          Status:
        </span>{" "}
        <span className={vehicleStatusBadgeClass(vehicle.status)}>
          {vehicle.status}
        </span>
      </p>
      <MobileListField label="Movement Status">{vehicle.movement}</MobileListField>
      <MobileListField label="Color">{vehicle.color}</MobileListField>
      <MobileListField label="Agency">{vehicle.agency}</MobileListField>
      <div className={`mt-3 ${rowActionsContainerClassName}`}>
        {showAgencyMapping ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onMapAgency(vehicle.id)}
          >
            Agency mapping
          </Button>
        ) : null}
        <DetailRowActionButton
          type="button"
          disabled={!crud.canRead}
          onClick={() =>
            navigate(`/vehicle/list/${encodeURIComponent(vehicle.id)}`, {
              state: withListReturnTo(returnTo),
            })
          }
        />
        <LocateVehicleButton vehicle={vehicle} onLocate={onLocate} />
        <DeleteRowActionButton
          type="button"
          disabled={!crud.canDelete || deleteBusy}
          onClick={() => onAskDelete(vehicle.id)}
        />
      </div>
    </MobileListCard>
  );
}

function VehicleTableRow({
  serialNo,
  vehicle,
  crud,
  showAgencyMapping,
  onMapAgency,
  onAskDelete,
  onAssignQuota,
  onLocate,
  deleteBusy,
  assignQuotaBusy,
  returnTo,
}: {
  serialNo: number;
  vehicle: VehicleListRow;
  crud: ReturnType<typeof useRouteCrudPermissions>;
  showAgencyMapping: boolean;
  onMapAgency: (vehicleId: string) => void;
  onAskDelete: (id: string) => void;
  onAssignQuota: (vehicle: VehicleListRow) => void;
  onLocate: (vehicle: VehicleListRow) => void;
  deleteBusy: boolean;
  assignQuotaBusy: boolean;
  returnTo: string;
}) {
  const navigate = useNavigate();
  const needsQuotaInitial =
    vehicle.quota_initialized === false && vehicle.fuel_quota_applicable;

  return (
    <tr className="border-t border-[var(--fms-strokes)]">
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="tabular-nums text-[var(--fms-text-subheading)]">
            {serialNo}
          </span>
          {needsQuotaInitial ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn(
                    "h-7 w-7 shrink-0 cursor-pointer rounded-lg border bg-[var(--fms-warning-fill)] p-0 shadow-none hover:brightness-[0.98] [&_svg]:size-3.5 disabled:animate-none",
                    "fms-quota-blink",
                  )}
                  disabled={!crud.canUpdate || assignQuotaBusy}
                  onClick={() => onAssignQuota(vehicle)}
                >
                  <Fuel aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>There is no vehicle quota assigned. Click to Assign.</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      </td>
      <td className="px-4 py-3">{vehicle.registration_number}</td>
      <td className="px-4 py-3">{vehicle.makeModel}</td>
      <td className="px-4 py-3">
        <span className={vehicleStatusBadgeClass(vehicle.status)}>
          {vehicle.status}
        </span>
      </td>
      <td className="px-4 py-3">{vehicle.movement}</td>
      <td className="px-4 py-3">{vehicle.color}</td>
      <td className="px-4 py-3">{vehicle.agency}</td>

      <td className="px-4 py-3">
        <div className={rowActionsContainerClassName}>
          {showAgencyMapping ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 px-2.5"
              onClick={() => onMapAgency(vehicle.id)}
            >
              Agency mapping
            </Button>
          ) : null}
          <DetailRowActionButton
            type="button"
            disabled={!crud.canRead}
            onClick={() =>
              navigate(`/vehicle/list/${encodeURIComponent(vehicle.id)}`, {
                state: withListReturnTo(returnTo),
              })
            }
          />
          <LocateVehicleButton vehicle={vehicle} onLocate={onLocate} />
          <EditRowActionButton
            type="button"
            disabled={!crud.canUpdate}
            onClick={() =>
              navigate(`/vehicle/list/${encodeURIComponent(vehicle.id)}/edit`, {
                state: withListReturnTo(returnTo),
              })
            }
          />

          <DeleteRowActionButton
            type="button"
            disabled={!crud.canDelete || deleteBusy}
            onClick={() => onAskDelete(vehicle.id)}
          />
        </div>
      </td>
    </tr>
  );
}

function LocateVehicleButton({
  vehicle,
  onLocate,
}: {
  vehicle: VehicleListRow;
  onLocate: (vehicle: VehicleListRow) => void;
}) {
  if (!hasGpsDevice(vehicle.gps_device_imei)) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 w-8 cursor-pointer rounded-lg border border-[var(--fms-info-border)] bg-[var(--fms-info-fill)] p-0 text-[var(--fms-info-text)] shadow-none hover:brightness-[0.98] [&_svg]:size-3.5"
          aria-label={`View location for ${vehicle.registration_number}`}
          onClick={() => onLocate(vehicle)}
        >
          <MapPinSearch aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent>View location</TooltipContent>
    </Tooltip>
  );
}
