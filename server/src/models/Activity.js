import mongoose from 'mongoose';

const activitySchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      index: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    userName: {
      type: String,
      default: 'System'
    },
    userColor: {
      type: String,
      default: '#6366F1'
    },
    action: {
      type: String,
      required: true,
      maxlength: 80
    },
    target: {
      type: String,
      default: '',
      maxlength: 140
    },
    details: {
      type: String,
      default: '',
      maxlength: 260
    },
    severity: {
      type: String,
      enum: ['info', 'success', 'warning', 'security'],
      default: 'info'
    }
  },
  {
    timestamps: true
  }
);

activitySchema.index({ workspaceId: 1, createdAt: -1 });

export const Activity = mongoose.model('Activity', activitySchema);
