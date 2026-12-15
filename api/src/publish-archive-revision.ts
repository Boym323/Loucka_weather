import {publishArchiveRevisionMarker} from './archive-revision-marker.js';
try{
 if(process.argv.slice(2).join(' ')!=='--confirmed'||!process.env.WEATHER_ARCHIVE_REVISION_FILE)
  throw Error('Explicit confirmation and configured revision marker are required');
 await publishArchiveRevisionMarker(process.env.WEATHER_ARCHIVE_REVISION_FILE);
 console.info('Archive revision marker published');
}catch{
 console.error('Archive revision marker publication failed');process.exitCode=1;
}
