"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import { useSession } from "@/lib/auth-client";
import { useGetPendingPoliciesQuery } from "@/redux/features/policy/policyApi";
import { IPolicy } from "@/types/policy.type";
import { toast } from "sonner";
import { useDispatch } from "react-redux";
import { apiSlice } from "@/redux/api/apiSlice";
import type { Notification as ApiNotification } from "@/redux/features/notification/notificationApi";
import { useGetNotificationsQuery } from "@/redux/features/notification/notificationApi";

interface SocketContextType {
    socket: Socket | null;
    isConnected: boolean;
}

const SocketContext = createContext<SocketContextType>({
    socket: null,
    isConnected: false,
});

export const useSocket = () => useContext(SocketContext);

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { data: session } = useSession();
    const [socket, setSocket] = useState<Socket | null>(null);
    const [isConnected, setIsConnected] = useState(false);
    const dispatch = useDispatch();
    const seenNotificationIds = useRef<Set<string>>(new Set());
    const notificationFeedReady = useRef(false);
    const { data: recentNotifications } = useGetNotificationsQuery(
        { limit: 20, skip: 0 },
        { skip: !session?.user?.id, pollingInterval: 10000 },
    );

    const playNotificationSound = useCallback(() => {
        try {
            const AudioContextConstructor = window.AudioContext ||
                (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!AudioContextConstructor) return;
            const audioContext = new AudioContextConstructor();
            const oscillator = audioContext.createOscillator();
            const gain = audioContext.createGain();
            oscillator.type = "sine";
            oscillator.frequency.setValueAtTime(880, audioContext.currentTime);
            oscillator.frequency.exponentialRampToValueAtTime(660, audioContext.currentTime + 0.16);
            gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.08, audioContext.currentTime + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.22);
            oscillator.connect(gain).connect(audioContext.destination);
            oscillator.start();
            oscillator.stop(audioContext.currentTime + 0.24);
            oscillator.addEventListener("ended", () => void audioContext.close());
        } catch {
            // Browsers may block audio until the user interacts with the page.
        }
    }, []);

    const showNotification = useCallback((notification: ApiNotification) => {
        if (seenNotificationIds.current.has(notification._id)) return;
        seenNotificationIds.current.add(notification._id);
        dispatch(apiSlice.util.invalidateTags(["Notification"]));
        playNotificationSound();
        toast(notification.title, {
            description: notification.message,
            duration: 10000,
            action: notification.actionUrl
                ? {
                      label: notification.actionLabel || "Open",
                      onClick: () => window.open(notification.actionUrl!, "_blank", "noopener,noreferrer"),
                  }
                : undefined,
        });
    }, [dispatch, playNotificationSound]);

    useEffect(() => {
        if (!recentNotifications) return;
        const incoming = recentNotifications.filter(
            (notification) => !seenNotificationIds.current.has(notification._id),
        );
        if (!notificationFeedReady.current) {
            recentNotifications.forEach((notification) => seenNotificationIds.current.add(notification._id));
            notificationFeedReady.current = true;
            return;
        }
        incoming.forEach(showNotification);
    }, [recentNotifications, showNotification]);
    
    // We'll use this to trigger a refetch of pending policies when a new one is prompted
    const { refetch: refetchPending } = useGetPendingPoliciesQuery(undefined, {
        skip: !session?.user?.id,
    });

    useEffect(() => {
        if (session?.user?.id) {
            const socketInstance = io(process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_APP_URL || "", {
                withCredentials: true,
            });

            socketInstance.on("connect", () => {
                setIsConnected(true);
                console.log("Socket connected:", socketInstance.id);
                socketInstance.emit("authenticate", session.user.id);
            });

            socketInstance.on("disconnect", () => {
                setIsConnected(false);
                console.log("Socket disconnected");
            });

            socketInstance.on("policy:prompt", (policy: IPolicy) => {
                console.log("New policy prompt received:", policy.title);
                toast.info(`New Policy: ${policy.title}`, {
                    description: "A new policy requires your attention.",
                });
                refetchPending();
            });

            socketInstance.on("notification:new", (notification: ApiNotification) => {
                showNotification(notification);
            });

            queueMicrotask(() => setSocket(socketInstance));

            return () => {
                socketInstance.disconnect();
            };
        }
    }, [dispatch, refetchPending, session?.user?.id, showNotification]);

    return (
        <SocketContext.Provider value={{ socket, isConnected }}>
            {children}
        </SocketContext.Provider>
    );
};
