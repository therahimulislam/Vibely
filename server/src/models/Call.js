const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    trace:{type:String, default:()=>crypto.randomUUID(), index:true}, chatId:{type:String,index:true}, originalChatId:String, originalRecipient:String,
    _id:String, host:String, socket:String, to:String, answerer:String,
    videoRequest:{type:new mongoose.Schema({
        id:String, requester:String, accepted:Boolean, ready:[String], until:Date,
    },{_id:false})},
    kind:String, room:String, sfu:Boolean, revision:{type:Number,default:0}, invited:[String], peers:[{_id:false,id:String,socket:String,name:String,avatar:String,username:String}],
    offer:mongoose.Schema.Types.Mixed, callerInfo:mongoose.Schema.Types.Mixed, ringing:Boolean,
    early:[mongoose.Schema.Types.Mixed],
    expiresAt:{type:Date, expires:0},
});
schema.index({host:1},{unique:true});
schema.index({socket:1});
schema.index({answerer:1},{sparse:true});
module.exports = mongoose.model('Call',schema);
