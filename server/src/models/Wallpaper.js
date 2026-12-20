const mongoose = require('mongoose');

// One private, revisioned document per owner. Nothing is included in User
// projections, participant profiles, public uploads or chat history.
module.exports = mongoose.model('Wallpaper', new mongoose.Schema({
    _id: mongoose.Schema.Types.ObjectId,
    revision: Number,
    global: mongoose.Schema.Types.Mixed,
    chats: mongoose.Schema.Types.Mixed,
    favorites: [mongoose.Schema.Types.Mixed],
    photos: {type:[{_id:false,id:String,data:Buffer}], select:false},
}, {minimize:false, versionKey:false}));
