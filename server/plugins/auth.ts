import { createHash, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import type { AppConfig } from '../config';
import type { Principal, RequirePrincipal } from '../types';

const COOKIE_NAME = 'ai_chat_session';
const loginSchema = z
  .object({
    email: z.string().email().max(254),
    password: z.string().min(8).max(256),
  })
  .strict();

function createUserId(email: string): string {
  return createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 24);
}

function safeStringEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return timingSafeEqual(leftBuffer, rightBuffer);
}

function cookieOptions(config: AppConfig) {
  return {
    path: '/',
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'lax' as const,
    maxAge: config.sessionTtlSeconds,
  };
}

export async function registerAuth(
  app: FastifyInstance,
  config: AppConfig,
): Promise<{ requirePrincipal: RequirePrincipal }> {
  const secret = new TextEncoder().encode(config.sessionSecret);
  app.decorateRequest('principal', null);

  const signPrincipal = async (principal: Principal): Promise<string> =>
    new SignJWT({
      email: principal.email,
      workspaceId: principal.workspaceId,
      role: principal.role,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(principal.userId)
      .setIssuedAt()
      .setExpirationTime(`${config.sessionTtlSeconds}s`)
      .setAudience('ai-chat-web')
      .setIssuer('ai-chat-api')
      .sign(secret);

  const verifySession = async (token: string): Promise<Principal | null> => {
    try {
      const { payload } = await jwtVerify(token, secret, {
        audience: 'ai-chat-web',
        issuer: 'ai-chat-api',
      });
      if (
        !payload.sub ||
        typeof payload.email !== 'string' ||
        typeof payload.workspaceId !== 'string' ||
        (payload.role !== 'member' && payload.role !== 'admin')
      ) {
        return null;
      }
      return {
        userId: payload.sub,
        email: payload.email,
        workspaceId: payload.workspaceId,
        role: payload.role,
      };
    } catch {
      return null;
    }
  };

  const issueSession = async (reply: FastifyReply, principal: Principal): Promise<void> => {
    const token = await signPrincipal(principal);
    reply.setCookie(COOKIE_NAME, token, cookieOptions(config));
  };

  const resolvePrincipal = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<Principal | null> => {
    const token = request.cookies[COOKIE_NAME];
    if (token) {
      const principal = await verifySession(token);
      if (principal) return principal;
    }

    if (config.authMode !== 'demo') return null;

    const principal: Principal = {
      userId: 'demo-user',
      email: 'demo@example.com',
      workspaceId: config.bootstrapWorkspaceId,
      role: 'admin',
    };
    await issueSession(reply, principal);
    return principal;
  };

  const requirePrincipal: RequirePrincipal = async (request, reply) => {
    const principal = await resolvePrincipal(request, reply);
    if (!principal) {
      await reply.code(401).send({
        error: 'AUTH_REQUIRED',
        message: 'A valid session is required.',
      });
      return;
    }
    request.principal = principal;
  };

  app.get('/api/auth/session', async (request, reply) => {
    const principal = await resolvePrincipal(request, reply);
    if (!principal) {
      return reply.code(401).send({ error: 'AUTH_REQUIRED' });
    }
    return { principal };
  });

  app.post('/api/auth/login', {
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    if (config.authMode !== 'local') {
      return reply.code(404).send({ error: 'NOT_FOUND' });
    }

    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_CREDENTIALS' });
    }

    const email = parsed.data.email.toLowerCase();
    const emailMatches = safeStringEqual(email, config.bootstrapAdminEmail);
    const passwordMatches = config.bootstrapAdminPasswordHash
      ? await bcrypt.compare(parsed.data.password, config.bootstrapAdminPasswordHash)
      : false;

    if (!emailMatches || !passwordMatches) {
      return reply.code(401).send({ error: 'INVALID_CREDENTIALS' });
    }

    const principal: Principal = {
      userId: createUserId(email),
      email,
      workspaceId: config.bootstrapWorkspaceId,
      role: 'admin',
    };
    await issueSession(reply, principal);
    return { principal };
  });

  app.post('/api/auth/logout', async (_request, reply) => {
    reply.clearCookie(COOKIE_NAME, { path: '/' });
    return reply.code(204).send();
  });

  return { requirePrincipal };
}
