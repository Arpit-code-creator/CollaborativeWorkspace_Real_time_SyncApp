import mongoose from 'mongoose';

const boardStateSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      unique: true,
      index: true
    },
    yjsState: {
      type: Buffer,
      default: null
    },
    revision: {
      type: Number,
      default: 1
    },
    cardCount: {
      type: Number,
      default: 0
    },
    lastEditedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  },
  {
    timestamps: true
  }
);

export const BoardState = mongoose.model('BoardState', boardStateSchema);
