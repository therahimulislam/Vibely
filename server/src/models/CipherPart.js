const mongoose = require('mongoose');
const partSchema = new mongoose.Schema({
    chatId:mongoose.Schema.Types.ObjectId, ref:String, index:Number, total:Number,
    data:{type:String,select:false}, checkedAt:Date,
});
partSchema.index({chatId:1,ref:1,index:1},{unique:true});
partSchema.index({index:1,checkedAt:1});
module.exports = mongoose.model('CipherPart',partSchema);
