export const faceWarning=(count,elapsed)=>count===0
  ? {reason:'FACE_CHECK_MISSING',warn:elapsed>=5000,pause:elapsed>=15000}
  : count>1?{reason:'MULTIPLE_FACES',warn:true,pause:elapsed>=10000}:null;
