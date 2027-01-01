import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from "@nestjs/common";
import type { AuthenticatedUser } from "../../../shared/security";
import {
  formatBusinessStatus,
  salesStatusSchema,
  type SalesMutation,
  type SalesQuery,
} from "../domain/schemas/sales.schema";
import { VietRadarSalesRepository, type SalesLead } from "../infrastructure/sales.repository";
import { VietRadarSyncService } from "./radar-sync.service";

function platformActor(user?: AuthenticatedUser) {
  if (!user?.userId || !user.roleId) throw new UnauthorizedException();
  if (user.userType !== "VIETSAGE_ADMIN") {
    throw new ForbiddenException("Chỉ tài khoản nền tảng được sử dụng VietRadar.");
  }
  return user;
}

function presentLead(lead: SalesLead, userId: string) {
  const { overtureId: _overtureId, ...publicFields } = lead as SalesLead & { overtureId?: string };
  return {
    ...publicFields,
    businessStatus: lead.businessStatus ? formatBusinessStatus(lead.businessStatus) : null,
    firstSeen: lead.firstSeen.toISOString().slice(0, 10),
    nextFollowUpAt: lead.nextFollowUpAt?.toISOString() ?? null,
    status: salesStatusSchema.parse(lead.status),
    ownedByMe: lead.assigneeId === userId,
  };
}

@Injectable()
export class VietRadarSalesService {
  constructor(
    private readonly leads: VietRadarSalesRepository,
    @Optional() private readonly sync?: VietRadarSyncService,
  ) {}

  async list(user: AuthenticatedUser | undefined, query: SalesQuery) {
    const actor = platformActor(user);
    if (this.sync) {
      await this.sync.ensureFresh();
    }
    const { items, total } = await this.leads.list(query);
    return {
      items: items.map((lead) => presentLead(lead, actor.userId)),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async change(user: AuthenticatedUser | undefined, id: string, input: SalesMutation) {
    const actor = platformActor(user);
    const lead = await this.leads.saveWithActivity(id, actor.userId, actor.fullName ?? null, input);
    if (lead) return presentLead(lead, actor.userId);
    if (!(await this.leads.exists(id))) {
      throw new NotFoundException("Không tìm thấy khách hàng tiềm năng.");
    }
    if (input.action === "claim") {
      throw new ConflictException("Khách hàng này đã có người phụ trách.");
    }
    throw new ForbiddenException("Chỉ người phụ trách mới được cập nhật khách hàng này.");
  }
}
