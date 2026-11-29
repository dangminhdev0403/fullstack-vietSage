import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { PrismaModule } from "../../prisma/prisma.module";
import { AuthController } from "./api/auth.controller";
import { HotelUsersController } from "./api/hotel-users.controller";
import { PermissionsController, RolesController } from "./api/rbac.controller";
import { ScannerAuthController } from "./api/scanner-auth.controller";
import { AuthService } from "./application/authentication.service";
import { AuthorizationService } from "./application/authorization.service";
import { HotelUsersService } from "./application/hotel-users.service";
import { HotelUserDirectoryService } from "./application/hotel-user-directory.service";
import { RbacService } from "./application/rbac.service";
import { BusinessPermissionSyncService } from "./application/business-permission-sync.service";
import { ScannerAuthService } from "./application/scanner-auth.service";
import { AuthRepository } from "./infrastructure/repositories/auth.repository";
import { HotelUsersRepository } from "./infrastructure/repositories/hotel-users.repository";
import { RbacRepository } from "./infrastructure/repositories/rbac.repository";
import { ScannerAuthRepository } from "./infrastructure/repositories/scanner-auth.repository";
import { JwtStrategy } from "./infrastructure/strategies/jwt.strategy";
import { LocalStrategy } from "./infrastructure/strategies/local.strategy";

@Module({
  imports: [
    PrismaModule,
    PassportModule.register({
      defaultStrategy: "jwt",
      session: false,
    }),
    JwtModule.register({}),
  ],
  controllers: [
    AuthController,
    RolesController,
    PermissionsController,
    HotelUsersController,
    ScannerAuthController,
  ],
  providers: [
    AuthService,
    AuthRepository,
    AuthorizationService,
    BusinessPermissionSyncService,
    LocalStrategy,
    JwtStrategy,
    RbacService,
    RbacRepository,
    HotelUsersService,
    HotelUserDirectoryService,
    HotelUsersRepository,
    ScannerAuthService,
    ScannerAuthRepository,
  ],
  exports: [AuthService, AuthorizationService, HotelUserDirectoryService, JwtModule],
})
export class IdentityModule {}
