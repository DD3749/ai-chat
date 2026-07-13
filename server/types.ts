import type { FastifyReply, FastifyRequest } from 'fastify';

export type UserRole = 'member' | 'admin';

export interface Principal {
  userId: string;
  email: string;
  workspaceId: string;
  role: UserRole;
}

export type AuthenticatedRequest = FastifyRequest & { principal: Principal };

export type RequirePrincipal = (
  request: FastifyRequest,
  reply: FastifyReply,
) => Promise<void>;

declare module 'fastify' {
  interface FastifyRequest {
    principal: Principal | null;
  }
}
