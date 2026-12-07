import { Injectable } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy } from "passport-jwt";
import type { Request } from "express";
import { loadAppConfig } from "../../../../common/config/env.config";
import { AuthService } from "../../application/authentication.service";

interface AccessTokenPayload {
  jti: string;
  sid: string;
  sub: string;
  email: string;
  roleId: string;
  type: "access";
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, "jwt") {
  constructor(private readonly authService: AuthService) {
    const config = loadAppConfig();
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.auth.jwtAccessSecret,
      issuer: config.auth.jwtIssuer,
      audience: config.auth.jwtAudience,
      passReqToCallback: true,
    });
  }

  async validate(request: Request, payload: AccessTokenPayload) {
    const path = request.path;
    const scannerClient =
      (request.method === "GET" && /^\/auth\/scanner\/account\/context\/?$/.test(path)) ||
      (request.method === "POST" &&
        /^\/auth\/scanner\/account\/workstation\/bind\/?$/.test(path)) ||
      (request.method === "DELETE" && /^\/auth\/scanner\/account\/?$/.test(path)) ||
      (request.method === "POST" && /^\/auth\/scanner\/account\/web-ticket\/?$/.test(path));
    return this.authService.validateJwtPayload(payload, scannerClient);
  }
}
