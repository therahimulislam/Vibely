import {light,dust} from './ink.mjs';
import {outdoors} from './outdoors.mjs';
import {wild} from './wild.mjs';
import {daily} from './everyday.mjs';
import {sky} from './sky.mjs';

import {studio,cabinet} from './studio.mjs';
export const art = {...studio,...cabinet,...light,...dust,...outdoors,...daily,...wild,...sky};
const signature = Object.keys({...outdoors,...daily,...wild,...sky})
    .filter(n=>!'crater station capsule tape controller scarf galaxy phases orbit atlas boot cone waterfall shell rod dragonfly windmill lighthouse'.split(' ').includes(n));
const collections = {
    'vibely-signature': [signature.join(' '),'spark whisper pair heart sprout wave flight twigs note loop petal plane mail cloud pine berries bud wings star'],
    'cosmic-dreams':['planet astronaut rocket satellite telescope station moon meteor phases crater stars comet capsule galaxy orbit atlas','star spark orbit loop pair planet moon meteor flare stars comet'],
    'botanical-journal':['flower fern monstera eucalyptus olive mushroom wings dragonfly bee berries acorn pods vine stalk bloom tulip snail leaf','sprout petal bud twigs bee wings berries acorn blossom daisy leaf'],
    'little-things':['coffee croissant book pencil journal novel lamp record headphones camera cat plant shoe clock bag biscuits controller mugs pot specs scarf ice','heart note pair whisper twigs petal mail mugs biscuits pencil ice'],
    'midnight-club':['moon record city window midnight nightFlower headphones telescope owl moth pendant moonNap stars galaxy conversation','spark star flare note nightFlower pair moon orbit city'],
    'love-letters':['rose mail seal ribbon birds bouquet locket gift strawberry candle leafHeart flourish toast scarfFriends blossom','heart petal pair bud sprout ribbon seal flourish twigs birds spark'],
    'japanese-zen':['blossom bamboo pine koi crane fan pot hills mist tide maple lantern bonsai olive pebble','wave petal flight bud pebble twigs blossom mist koi bamboo'],
    'wanderlust':['plane compass map horizon tent bag case binoculars sail lighthouse balloon bike island camera route road van kite','flight loop wave pair cloud pine sail plane route paddles spark'],
    'retro-nostalgia':['tape record camera instant arcade tv player phone skate disk monitor controller radio film disco snapshot piano','note flare pair star tape record whisper film spark controller'],
    'geometric-studio':['rings arch spiral fanLeaf clover cube twist globe modular lace orbit lattice','loop pair flare wave spiral modular rings cube clover petal'],
    'dreamscape':['floating cloudHouse moonNap whale steps garden skyTea castle planetTree flyingBook bottle door up moth balloonPair','star spark heart bud loop cloud wings flight moon balloonPair pair'],
    'quiet-luxury':['flourishLeaf twist deco lace medallion lattice pendant jewel shell fanLeaf stalk nightFlower clover','petal twigs spark pair lace deco pendant jewel bloom flourish'],
    'weekend-escape':['lake canoe horizon cabin boot tent blanket van rod camera bonfire scarfFriends picnic camp creek road bag compass paddles grove','pine flight wave loop plane twigs note pair sprout cloud tent paddles'],
    'golden-hour':['sun hills meadow flower birds cottage cloud bridge daisy windmill bench benchTalk kite tulip picnic island','flight sprout petal bud daisy cloud sun twigs flare bee flower'],
    'evergreen':['grove creek fox hare fern mushroom leaf waterfall cabin cone bird stag owl stalk snail acorn pine berries','pine petal bud sprout flight wave twigs acorn cone bird fern'],
    'after-hours':['window nightCup lamp book moonNap midnight muffin cat headphones city cottage conversation candle moon biscuits novel owl specs','star note whisper pair spark heart moon cloud mail window mugs'],
};
export function tiers(id) {
    const [large,small] = collections[id];
    const names = [large.split(' '),small.split(' '),Object.keys(dust)];
    for (const name of names.flat()) if (!art[name]) throw Error('Missing pen drawing: '+name);
    return names;
}
