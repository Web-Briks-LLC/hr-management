import { Server as SocketIOServer } from 'socket.io';
import { Server as HttpServer } from 'http';
import envConfig from './config/env.config.js';
import { auth } from './lib/auth.js';
import { getBlockedStaff } from './lib/staff-access.js';

let io: SocketIOServer;

export const initSocket = (server: HttpServer) => {
    io = new SocketIOServer(server, {
        cors: {
            origin: envConfig.trusted_origins.split(','),
            methods: ['GET', 'POST'],
            credentials: true,
        },
    });

    io.use(async (socket, next) => {
        try {
            const session = await auth.api.getSession({
                headers: socket.request.headers,
                query: { disableRefresh: true },
            });
            if (session?.user.role) {
                socket.data.userId = session.user.id;
                return next();
            }
        } catch {
            return next(new Error('Portal access denied.'));
        }
        return next(new Error('Authentication required.'));
    });

    return io;
};

export const emitToPortal = async (event: string, data: unknown, targetUserIds?: string[]) => {
    if (!io) return;
    const targets = targetUserIds && new Set(targetUserIds);
    const sockets = [...io.sockets.sockets.values()].filter(socket =>
        !targets || targets.has(socket.data.userId),
    );
    if (!sockets.length) return;

    try {
        const userIds = [...new Set<string>(sockets.map(socket => socket.data.userId))];
        const blocked = await getBlockedStaff(userIds);
        for (const socket of sockets) {
            if (blocked.has(socket.data.userId)) socket.disconnect();
            else socket.emit(event, data);
        }
    } catch (error) {
        console.error('Failed to verify staff access for portal events:', error);
    }
};

export const emitToUser = (userId: string, event: string, data: unknown) => {
    void emitToPortal(event, data, [userId]);
};

export const broadcastPolicyPrompt = (
    targetUserIds: string[],
    policyData: unknown,
) => {
    void emitToPortal('policy:prompt', policyData, targetUserIds);
};
