import mongoose from 'mongoose';

const documentSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      index: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      default: 'Untitled Page',
      maxlength: 140
    },
    icon: {
      type: String,
      default: '📄'
    },
    // Encoded Yjs CRDT document state (merged update vector)
    yjsState: {
      type: Buffer,
      default: null
    },
    // Monotonic server persistence revision for telemetry/history
    revision: {
      type: Number,
      default: 1
    },
    // Plain text excerpt for sidebar search & previews
    excerpt: {
      type: String,
      default: '',
      maxlength: 300
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    lastEditedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    lastEditedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

documentSchema.index({ workspaceId: 1, updatedAt: -1 });

export const DocumentModel = mongoose.model('Document', documentSchema);
