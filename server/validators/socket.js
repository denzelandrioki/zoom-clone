const { z } = require('zod');

const socketIdSchema = z.string().min(5).max(255);
const rtcDescriptionSchema = z.object({
  type: z.enum(['offer', 'answer']),
  sdp: z.string().min(1)
});
const iceCandidateSchema = z.object({
  candidate: z.string().min(1),
  sdpMid: z.string().nullable().optional(),
  sdpMLineIndex: z.number().int().min(0).nullable().optional()
});

const joinRoomSchema = z.object({
  roomId: z.string().uuid(),
  userId: z.string().min(3).max(100)
});

const offerSchema = z.object({
  target: socketIdSchema,
  offer: rtcDescriptionSchema
});

const answerSchema = z.object({
  target: socketIdSchema,
  answer: rtcDescriptionSchema
});

const iceCandidateEventSchema = z.object({
  target: socketIdSchema,
  candidate: iceCandidateSchema
});

const safeParse = (schema, payload) => {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const message = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    return { success: false, message };
  }
  return { success: true, data: result.data };
};

module.exports = {
  schemas: {
    joinRoom: joinRoomSchema,
    offer: offerSchema,
    answer: answerSchema,
    ice: iceCandidateEventSchema
  },
  safeParse
};


