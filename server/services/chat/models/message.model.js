import mongoose from 'mongoose';

const artifactSchema = new mongoose.Schema({
    id: {
        type: Number,
    },
    type: {
        type: String,
    },
    title: {
        type: String,
    },
    format: String,
    url: String,
    files: [
        {
            name: {
                type: String,
            },
            content: {
                type: String,
            },
        }
    ]
}, { _id: false });

const messageSchema = new mongoose.Schema({
    conversationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Conversation',
        required: true
    },
    role: {
        type: String,
        enum: ['user', 'assistant'],
        required: true
    },
    content: {
        type: String,
        required: true
    },
    images: {
        type: [String],
        default: []
    },
    artifacts: {
        type: [artifactSchema],
        default: []
    }
}, { timestamps: true });

const Message = mongoose.model('Message', messageSchema);

export default Message;