const { z } = require('zod');

const MAX_METADATA_KEYS = 20;
const MAX_METADATA_VALUE_LENGTH = 256;

const metadataValueSchema = z.union([
  z.string().max(MAX_METADATA_VALUE_LENGTH),
  z.number(),
  z.boolean(),
  z.null()
]);

const metadataSchema = z
  .record(metadataValueSchema)
  .superRefine((val, ctx) => {
    if (Object.keys(val).length > MAX_METADATA_KEYS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Metadata must have at most ${MAX_METADATA_KEYS} keys`
      });
    }
  })
  .optional()
  .default({});

const createRoomBodySchema = z.object({
  metadata: metadataSchema
});

const roomIdParamSchema = z.object({
  roomId: z.string().uuid()
});

module.exports = {
  createRoomBodySchema,
  roomIdParamSchema
};


