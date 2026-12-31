import { reaction } from 'mobx'
import { AStore } from '../main/astore'
import { io, layer_util } from '../util/oldSystem'
import Locale from '../locale/locale'
import { store as session_store } from '../session/session_store'
// import { session_ts } from '../entry'
// import * as session_ts from '../session/session'
import { core } from 'photoshop'
import { isCurrentTarget, targetId } from './target'

const executeAsModal = core.executeAsModal

export const store = new AStore({
    progress_layer: null,
    timer_id: null,
    progress_value: 0,
    progress_image: '',
    progress_image_height: 0,
    progress_label: Locale('Progress..'),
    can_update: true,
    can_update_progress_layer: true,
    live_progress_image: true,
})
declare let g_sd_url: string

async function updateProgressImage(progress_base64: string) {
    if (!isCurrentTarget()) return
    const id = targetId
    try {
        store.data.can_update_progress_layer = false
        await executeAsModal(
            async (context: any) => {
                if (!store.data.can_update || id !== targetId || !isCurrentTarget()) return
                const history_id = await context.hostControl.suspendHistory({
                    documentID: id,
                    name: 'Progress Image',
                })
                await Progress.deleteProgressLayer() // delete the old progress layer

                //update the progress image
                const selection_info = await session_store.data.selectionInfo

                const b_exsit = layer_util.Layer.doesLayerExist(
                    store.data.progress_layer
                )
                if (!b_exsit && progress_base64) {
                    const layer = await io.IO.base64ToLayer(
                        progress_base64,
                        'temp_progress_image.png',
                        selection_info?.left,
                        selection_info?.top,
                        selection_info?.width,
                        selection_info?.height
                    )
                    store.data.progress_layer = layer // sotre the new progress layer// TODO: make sure you delete the progress layer when the geneeration request end
                }
                await context.hostControl.resumeHistory(history_id)
            },
            { commandName: 'update progress layer' }
        )
    } catch (e) {
        console.warn(e)
    } finally {
        store.data.can_update_progress_layer = true
        if (!store.data.can_update) {
            //delete the last progress layer
            await Progress.deleteProgressLayer() // delete the old progress layer
        }
    }
}
reaction(
    () => {
        return store.data.progress_image
    },
    async (progress_image) => {
        if (!progress_image) return
        const timer = Progress.timer_id
        if (store.data.progress_image_height === 0) {
            const { width, height } = await io.getImageSize(progress_image)
            store.data.progress_image_height = height
        }
        const b_update_progress_layer = store.data.live_progress_image
        store.data.live_progress_image = b_update_progress_layer

        if (
            b_update_progress_layer &&
            timer === Progress.timer_id &&
            session_store.data.ui_settings.batch_size === 1 &&
            store.data.can_update_progress_layer &&
            store.data.can_update // progress is still active
        ) {
            Progress.pending = updateProgressImage(progress_image)
            await Progress.pending
        }
    }
)

export async function requestProgress() {
    try {
        console.log('requestProgress: ')

        const full_url = `${g_sd_url}/sdapi/v1/progress?skip_current_image=false`
        let request = await fetch(full_url)
        const json = await request.json()
        // console.log('progress json:', json)

        return json
    } catch (e) {
        console.warn(e)
        // console.log('json: ', json)
    }
    return null
}

export class Progress {
    static pending: Promise<void> = Promise.resolve()
    static timer_id: any = null
    static async deleteProgressImage() {
        // preview.store.updateProperty('image', null)

        await this.deleteProgressLayer()
    }

    static async deleteProgressLayer() {
        if (!store.data.progress_layer || !isCurrentTarget()) return
        try {
            await layer_util.deleteLayers([store.data.progress_layer]) // delete the old progress layer
            store.data.progress_layer = null
        } catch (e) {
            console.warn(e)
        }
    }

    static startTimer(callback: any, interval: number = 1500) {
        store.data.can_update = true
        //clear the old timer if it exist
        try {
            store.data.progress_value = 0
            store.data.progress_image = ''
            store.data.progress_image_height = 0
            store.data.progress_label = ''
            this.timer_id = clearInterval(this.timer_id)
        } catch (e) {
            console.warn(e)
        }

        this.timer_id = setInterval(callback, interval)
    }

    static async endTimer(callback: any) {
        try {
            this.timer_id = clearInterval(this.timer_id)
            store.data.can_update = false
        } catch (e) {
            console.warn(e)
        }
        try {
            await this.pending
            await callback()
        } catch (e) {
            console.warn(e)
        }
    }
}

export class ProgressAutomatic extends Progress {}

export class ProgressHordeNative {}
