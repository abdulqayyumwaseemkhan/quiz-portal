const mongoose = require('mongoose');

const platformSettingSchema = new mongoose.Schema(
  {
    singletonKey: {
      type: String,
      default: 'default',
      unique: true,
      index: true,
    },
    enableHtmlPracticeIde: {
      type: Boolean,
      default: true,
    },
    enableReactPracticeIde: {
      type: Boolean,
      default: true,
    },
    enableNodePracticeIde: {
      type: Boolean,
      default: false,
    },
    enablePythonPracticeIde: {
      type: Boolean,
      default: false,
    },
    enableMernPracticeIde: {
      type: Boolean,
      default: false,
    },
    defaultPracticeStack: {
      type: String,
      enum: ['vanilla', 'react', 'node', 'python', 'mern'],
      default: 'vanilla',
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PlatformSetting', platformSettingSchema);
