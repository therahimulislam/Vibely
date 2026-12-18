const { Schema, model } = require('mongoose');

// One private history row per person. Never retain offers, ICE candidates or media here.
const schema = new Schema({
    owner: {type: Schema.Types.ObjectId, required:true},
    chatId: {type: Schema.Types.ObjectId, required:true},
    trace: {type:String, required:true},
    kind: {type:String, enum:['audio','video'], required:true},
    outgoing: Boolean,
    group: Boolean,
    startedAt: Date,
    joinedAt: Date,
    endedAt: Date,
    declined: Boolean,
    hiddenInChat: Boolean,
});
schema.index({owner:1,_id:-1});
schema.index({owner:1,chatId:1,_id:-1});
schema.index({trace:1,owner:1},{unique:true});
module.exports = model('CallHistory',schema);
