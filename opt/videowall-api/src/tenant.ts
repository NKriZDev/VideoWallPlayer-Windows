import { prisma } from "./db.js";

export async function ensureTenant(tenantId: string) {
  const existing = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (existing) {
    return existing;
  }
  return prisma.tenant.create({ data: { id: tenantId } });
}

export async function ensureTenantSettings(tenantId: string) {
  const settings = await prisma.tenantSettings.findUnique({ where: { tenantId } });
  if (settings) {
    return settings;
  }
  return prisma.tenantSettings.create({
    data: {
      tenantId,
      defaultVideosRoot: "C:\\videos",
      fallbackFolder: "C:\\videos\\fallback",
      audioEnabled: false,
      orientation: "Landscape",
    },
  });
}
