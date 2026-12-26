import mongoose from 'mongoose';

const snapshotSchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
      index: true
    },
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true
    },
    label: {
      type: String,
      default: 'Manual snapshot',
      maxlength: 120
    },
    yjsState: {
      type: Buffer,
      required: true
    },
    previewBlocks: {
      type: [
        {
          type: { type: String },
          text: { type: String }
        }
      ],
      default: []
    },
    wordCount: {
      type: Number,
      default: 0
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    createdByName: {
      type: String,
      default: 'System'
    }
  },
  {
    timestamps: true
  }
);

snapshotSchema.index({ documentId: 1, createdAt: -1 });

export const Snapshot = mongoose.model('Snapshot', snapshotSchema);
