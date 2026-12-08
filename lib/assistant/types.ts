import { z } from "zod";

// Client-safe assistant contracts.

const seriesArgs = {
  roomId: z.string().min(1).max(32),
  weekday: z.number().int().min(0).max(6),
  startMin: z.number().int().min(0).max(1439),
  endMin: z.number().int().min(1).max(1440),
  frequency: z.enum(["WEEKLY", "BIWEEKLY"]),
};

const summary = z.string().max(300);

export const pendingActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("book_room"),
    args: z.object({
      roomId: z.string().min(1).max(32),
      classGapDay: z.iso.date().optional(),
      /** Omitted = book now. */
      start: z.iso.datetime({ offset: true }).optional(),
      durationMinutes: z.number().int().min(15).max(240),
    }),
    summary,
  }),
  z.object({
    type: z.literal("cancel_booking"),
    args: z.object({ bookingId: z.string().min(1).max(64) }),
    summary,
  }),
  z.object({
    type: z.literal("create_meeting"),
    args: z.object({
      title: z.string().max(80).optional(),
      startDate: z.iso.date(),
      endDate: z.iso.date(),
      ...seriesArgs,
    }),
    summary,
  }),
  z.object({
    type: z.literal("schedule_class"),
    args: z.object({ courseId: z.string().min(1).max(64), ...seriesArgs }),
    summary,
  }),
  z.object({
    type: z.literal("create_course"),
    args: z.object({
      code: z.string().min(1).max(20),
      title: z.string().min(2).max(120),
      termStart: z.iso.date(),
      termEnd: z.iso.date(),
    }),
    summary,
  }),
  z.object({
    type: z.literal("add_students"),
    args: z.object({ courseId: z.string().min(1).max(64), emails: z.string().min(1).max(5000) }),
    summary,
  }),
  z.object({ type: z.literal("generate_study_plan"), args: z.object({}), summary }),
  z.object({ type: z.literal("clear_study_plan"), args: z.object({}), summary }),
  z.object({
    type: z.literal("reclaim_ghost"),
    args: z.object({ roomId: z.string().min(1).max(32) }),
    summary,
  }),
]);

export type PendingAction = z.infer<typeof pendingActionSchema>;

export const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const assistantRequestSchema = z.object({
  messages: z.array(chatMessageSchema).max(40).default([]),
  timeZone: z.string().max(64).optional(),
  confirm: pendingActionSchema.optional(),
});

export type AssistantResponse =
  | { ok: true; reply: string; pendingAction?: PendingAction; changed?: boolean }
  | { ok: false; error: string };
