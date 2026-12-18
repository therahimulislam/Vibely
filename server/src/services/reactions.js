const Message = require('../models/Message');
const { visible } = require('./messageDelivery');
const { Types } = require('mongoose');
const segments = new Intl.Segmenter(undefined,{granularity:'grapheme'});

// Toggle one reaction per participant without overwriting concurrent reactions.
async function toggleReaction(messageId,userId,emoji) {
    if (typeof emoji !== 'string' || emoji.length>32 ||
        !/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(emoji) ||
        Array.from(segments.segment(emoji)).length!==1) {
        throw Object.assign(new Error('Choose one emoji'),{statusCode:400});
    }
    const owner = new Types.ObjectId(String(userId));
    const previous = {$ifNull:['$reactions',[]]};
    const others = {$filter:{input:previous,as:'r',cond:{$ne:['$$r.userId',owner]}}};
    const matches = {$filter:{input:previous,as:'r',cond:{$and:[
        {$eq:['$$r.userId',owner]},{$eq:['$$r.emoji',{$literal:emoji}]},
    ]}}};
    const updated=await Message.updateOne({_id:messageId,...visible(userId)},[
        {$set:{reactions:{$cond:[
            {$gt:[{$size:matches},0]},others,
            {$concatArrays:[others,{$literal:[{userId:owner,emoji,_id:new Types.ObjectId()}]}]},
        ]}}},
    ]);
    if (!updated.matchedCount) throw Object.assign(new Error('Message no longer available'),{statusCode:404});
}

module.exports = {toggleReaction};
