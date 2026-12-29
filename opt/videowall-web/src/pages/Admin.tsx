import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "../api";
import { useAuth } from "../auth";
import { Button, Card, Input, SecondaryButton } from "../components/ui";
import { useI18n } from "../i18n";

type AdminUser = {
  username: string;
  tenantId: string;
  quotaBytes: number | null;
  deviceLimit: number | null;
  isAdmin: boolean;
};

type DeviceRow = {
  id: string;
  name: string;
  createdAt: string;
  lastSeen: string | null;
  lastSyncAt: string | null;
  hostname: string | null;
  appVersion: string | null;
};

type CreateForm = {
  username: string;
  password: string;
  tenantId: string;
  quotaBytes: string;
  deviceLimit: string;
  isAdmin: boolean;
};

type EditForm = {
  tenantId: string;
  quotaBytes: string;
  deviceLimit: string;
  isAdmin: boolean;
};

const emptyCreate: CreateForm = {
  username: "",
  password: "",
  tenantId: "",
  quotaBytes: "",
  deviceLimit: "",
  isAdmin: false,
};

export function AdminPage() {
  const { token, isAdmin } = useAuth();
  const { t } = useI18n();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [createForm, setCreateForm] = useState<CreateForm>(emptyCreate);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedName = selectedUser?.username ?? "";

  const loadUsers = useCallback(async () => {
    if (!token) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<AdminUser[]>("/admin/users", token);
      setUsers(data);
      if (data.length > 0 && !selectedUser) {
        setSelectedUser(data[0]);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, selectedUser]);

  const loadDevices = useCallback(
    async (username: string) => {
      if (!token || !username) {
        setDevices([]);
        return;
      }
      try {
        const data = await apiRequest<DeviceRow[]>(`/admin/users/${encodeURIComponent(username)}/devices`, token);
        setDevices(data);
      } catch (err) {
        setError((err as Error).message);
      }
    },
    [token]
  );

  useEffect(() => {
    if (!isAdmin || !token) {
      return;
    }
    loadUsers();
  }, [isAdmin, token, loadUsers]);

  useEffect(() => {
    if (selectedUser) {
      setEditForm({
        tenantId: selectedUser.tenantId,
        quotaBytes: selectedUser.quotaBytes === null ? "" : String(selectedUser.quotaBytes),
        deviceLimit: selectedUser.deviceLimit === null ? "" : String(selectedUser.deviceLimit),
        isAdmin: selectedUser.isAdmin,
      });
      loadDevices(selectedUser.username);
    }
  }, [selectedUser, loadDevices]);

  const onCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiRequest("/admin/users", token, {
        method: "POST",
        body: JSON.stringify({
          username: createForm.username.trim(),
          password: createForm.password,
          tenantId: createForm.tenantId.trim(),
          quotaBytes: createForm.quotaBytes ? Number(createForm.quotaBytes) : null,
          deviceLimit: createForm.deviceLimit ? Number(createForm.deviceLimit) : null,
          isAdmin: createForm.isAdmin,
        }),
      });
      setCreateForm(emptyCreate);
      await loadUsers();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const onSaveUser = async () => {
    if (!token || !selectedUser || !editForm) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiRequest(`/admin/users/${encodeURIComponent(selectedUser.username)}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          tenantId: editForm.tenantId.trim(),
          quotaBytes: editForm.quotaBytes ? Number(editForm.quotaBytes) : null,
          deviceLimit: editForm.deviceLimit ? Number(editForm.deviceLimit) : null,
          isAdmin: editForm.isAdmin,
        }),
      });
      await loadUsers();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const onResetPassword = async () => {
    if (!token || !selectedUser || !resetPassword) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiRequest(`/admin/users/${encodeURIComponent(selectedUser.username)}/password`, token, {
        method: "PUT",
        body: JSON.stringify({ password: resetPassword }),
      });
      setResetPassword("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const onDeleteUser = async () => {
    if (!token || !selectedUser) {
      return;
    }
    if (!confirm(`${t("admin.deleteUser")}: ${selectedUser.username}?`)) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiRequest(`/admin/users/${encodeURIComponent(selectedUser.username)}`, token, { method: "DELETE" });
      setSelectedUser(null);
      setEditForm(null);
      setDevices([]);
      await loadUsers();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const onDeleteDevice = async (deviceId: string) => {
    if (!token || !selectedUser) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiRequest(
        `/admin/users/${encodeURIComponent(selectedUser.username)}/devices/${encodeURIComponent(deviceId)}`,
        token,
        { method: "DELETE" }
      );
      await loadDevices(selectedUser.username);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const onDeleteAllDevices = async () => {
    if (!token || !selectedUser) {
      return;
    }
    if (!confirm(`${t("admin.deleteAllDevices")} - ${selectedUser.username}?`)) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiRequest(`/admin/users/${encodeURIComponent(selectedUser.username)}/devices`, token, {
        method: "DELETE",
      });
      await loadDevices(selectedUser.username);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const sortedUsers = useMemo(() => {
    return [...users].sort((a, b) => a.username.localeCompare(b.username));
  }, [users]);

  if (!isAdmin) {
    return <div className="text-sm text-slate-300">{t("admin.noAccess")}</div>;
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t("admin.title")}</h1>
        <SecondaryButton onClick={loadUsers} disabled={loading}>
          Refresh
        </SecondaryButton>
      </div>

      {error && <div className="rounded-lg border border-red-900/40 bg-red-900/30 px-4 py-3 text-sm">{error}</div>}

      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <Card>
          <h2 className="text-lg font-semibold">{t("admin.users")}</h2>
          <div className="mt-4 max-h-[420px] overflow-auto rounded-lg border border-slate-800">
            <table className="w-full text-sm">
              <thead className="bg-slate-900/70 text-slate-300">
                <tr>
                  <th className="px-3 py-2 text-left">Username</th>
                  <th className="px-3 py-2 text-left">{t("admin.tenantId")}</th>
                  <th className="px-3 py-2 text-left">{t("admin.deviceLimit")}</th>
                  <th className="px-3 py-2 text-left">{t("admin.isAdmin")}</th>
                </tr>
              </thead>
              <tbody>
                {sortedUsers.map((user) => (
                  <tr
                    key={user.username}
                    className={`cursor-pointer border-t border-slate-800 ${
                      selectedName === user.username ? "bg-slate-800/50" : "hover:bg-slate-900/60"
                    }`}
                    onClick={() => setSelectedUser(user)}
                  >
                    <td className="px-3 py-2">{user.username}</td>
                    <td className="px-3 py-2">{user.tenantId}</td>
                    <td className="px-3 py-2">{user.deviceLimit ?? "-"}</td>
                    <td className="px-3 py-2">{user.isAdmin ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <h2 className="text-lg font-semibold">{t("admin.createUser")}</h2>
          <form className="mt-4 space-y-3" onSubmit={onCreate}>
            <Input
              placeholder={t("login.username")}
              value={createForm.username}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, username: e.target.value }))}
            />
            <Input
              type="password"
              placeholder={t("login.password")}
              value={createForm.password}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, password: e.target.value }))}
            />
            <Input
              placeholder={t("admin.tenantId")}
              value={createForm.tenantId}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, tenantId: e.target.value }))}
            />
            <Input
              placeholder={t("admin.quotaBytes")}
              value={createForm.quotaBytes}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, quotaBytes: e.target.value }))}
            />
            <Input
              placeholder={t("admin.deviceLimit")}
              value={createForm.deviceLimit}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, deviceLimit: e.target.value }))}
            />
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={createForm.isAdmin}
                onChange={(e) => setCreateForm((prev) => ({ ...prev, isAdmin: e.target.checked }))}
              />
              {t("admin.isAdmin")}
            </label>
            <Button disabled={loading}>{t("admin.addUser")}</Button>
          </form>
        </Card>
      </div>

      <Card>
        <h2 className="text-lg font-semibold">{t("admin.editUser")}</h2>
        {!selectedUser || !editForm ? (
          <div className="mt-4 text-sm text-slate-400">Select a user to edit.</div>
        ) : (
          <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_1fr]">
            <div className="space-y-3">
              <Input
                placeholder={t("login.username")}
                value={selectedUser.username}
                disabled
              />
              <Input
                placeholder={t("admin.tenantId")}
                value={editForm.tenantId}
                onChange={(e) => setEditForm((prev) => (prev ? { ...prev, tenantId: e.target.value } : prev))}
              />
              <Input
                placeholder={t("admin.quotaBytes")}
                value={editForm.quotaBytes}
                onChange={(e) => setEditForm((prev) => (prev ? { ...prev, quotaBytes: e.target.value } : prev))}
              />
              <Input
                placeholder={t("admin.deviceLimit")}
                value={editForm.deviceLimit}
                onChange={(e) => setEditForm((prev) => (prev ? { ...prev, deviceLimit: e.target.value } : prev))}
              />
              <label className="flex items-center gap-2 text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={editForm.isAdmin}
                  onChange={(e) => setEditForm((prev) => (prev ? { ...prev, isAdmin: e.target.checked } : prev))}
                />
                {t("admin.isAdmin")}
              </label>
              <div className="flex flex-wrap gap-2">
                <Button onClick={onSaveUser} disabled={loading}>
                  {t("admin.saveUser")}
                </Button>
                <SecondaryButton onClick={onDeleteUser} disabled={loading}>
                  {t("admin.deleteUser")}
                </SecondaryButton>
              </div>
            </div>

            <div className="space-y-3">
              <Input
                type="password"
                placeholder={t("admin.newPassword")}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
              />
              <Button onClick={onResetPassword} disabled={loading || !resetPassword}>
                {t("admin.resetPassword")}
              </Button>
              <div className="mt-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">{t("admin.devices")}</h3>
                  <SecondaryButton onClick={onDeleteAllDevices} disabled={loading}>
                    {t("admin.deleteAllDevices")}
                  </SecondaryButton>
                </div>
                <div className="mt-3 max-h-64 overflow-auto rounded-lg border border-slate-800">
                  {devices.length === 0 ? (
                    <div className="px-3 py-4 text-sm text-slate-400">{t("admin.noDevices")}</div>
                  ) : (
                    <table className="w-full text-sm">
                      <thead className="bg-slate-900/70 text-slate-300">
                        <tr>
                          <th className="px-3 py-2 text-left">ID</th>
                          <th className="px-3 py-2 text-left">{t("common.name")}</th>
                          <th className="px-3 py-2 text-left">{t("device.hostname")}</th>
                          <th className="px-3 py-2 text-left">{t("devices.lastSeen")}</th>
                          <th className="px-3 py-2 text-left"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {devices.map((device) => (
                          <tr key={device.id} className="border-t border-slate-800">
                            <td className="px-3 py-2 text-xs">{device.id}</td>
                            <td className="px-3 py-2">{device.name}</td>
                            <td className="px-3 py-2">{device.hostname ?? "-"}</td>
                            <td className="px-3 py-2">
                              {device.lastSeen ? new Date(device.lastSeen).toLocaleString() : "-"}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <SecondaryButton onClick={() => onDeleteDevice(device.id)} disabled={loading}>
                                {t("common.delete")}
                              </SecondaryButton>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
