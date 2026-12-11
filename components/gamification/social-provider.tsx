"use client";

import { createContext, useContext, type ReactNode } from "react";
import { followStudentAction, getPublicStudentProfileAction, getStudentFollowListAction, removeFollowerAction, searchVisibleStudentsAction, unfollowStudentAction } from "@/lib/gamification/social-actions";
import type { PublicStudentProfile, StudentIdentity } from "@/lib/gamification/social-contracts";

type FollowEntry = StudentIdentity & { avatarMode: "photo" | "badge"; avatarBadgeId: string | null; badgeTier: number | null };
export type StudentSocialAdapter = {
  profileHref?: (id: string) => string;
  profile: (id: string) => Promise<PublicStudentProfile | null>;
  search: (query: string) => Promise<StudentIdentity[]>;
  follow: (id: string) => Promise<unknown>;
  unfollow: (id: string) => Promise<unknown>;
  removeFollower: (id: string) => Promise<unknown>;
  subscribe?: (listener: () => void) => () => void;
  list: (direction: "followers" | "following", cursor?: string) => Promise<{ entries: FollowEntry[]; nextCursor: string | null }>;
};
const listeners = new Set<() => void>();
function notifyChanged() {
  listeners.forEach(listener => listener());
}
const liveSocialAdapter: StudentSocialAdapter = {
  profileHref: id => `/students/${encodeURIComponent(id)}`,
  profile: getPublicStudentProfileAction,
  search: searchVisibleStudentsAction,
  follow: async id => {
    const result = await followStudentAction(id);
    notifyChanged();
    return result;
  },
  unfollow: async id => {
    const result = await unfollowStudentAction(id);
    notifyChanged();
    return result;
  },
  removeFollower: async id => {
    const result = await removeFollowerAction(id);
    notifyChanged();
    return result;
  },
  subscribe: listener => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  list: getStudentFollowListAction,
};
const Context = createContext<StudentSocialAdapter>(liveSocialAdapter);
export function StudentSocialProvider({ value, children }: { value?: StudentSocialAdapter; children: ReactNode }) {
  return <Context.Provider value={value ?? liveSocialAdapter}>{children}</Context.Provider>;
}
export function useStudentSocial() {
  return useContext(Context);
}
