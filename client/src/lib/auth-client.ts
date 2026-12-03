import { createAuthClient } from 'better-auth/react';
import { inferAdditionalFields } from 'better-auth/client/plugins';

export const authClient = createAuthClient({
    baseURL: process.env.NEXT_PUBLIC_APP_URL,
    plugins: [
        inferAdditionalFields({
            user: {
                role: { type: 'string' },
                theme: { type: 'string' },
            },
        }),
    ],
});

export function isStaffAccessError(error: unknown): error is { code: string; message: string } {
    return typeof error === 'object' && error !== null &&
        'code' in error && (error.code === 'STAFF_INACTIVE' || error.code === 'STAFF_TERMINATED') &&
        'message' in error && typeof error.message === 'string';
}

export const {
    signIn,
    signOut,
    signUp,
    useSession,
    updateUser,
    changePassword,
    changeEmail,
    sendVerificationEmail,
    getSession,
    resetPassword,
    requestPasswordReset
} = authClient;
