import { Queue } from "bullmq";



const uploadQueue = new Queue('upload-file-queue', )




async function pushToQueue(id, filename, fileType, filePath){
    const res = await uploadQueue.add(`upload image of ${id}`,{id, filename, fileType, filePath})
    console.log(`job added to queues of ${id}`, res.id)
}



// pushToQueue("idididid","filename","type", "path")

export {pushToQueue}