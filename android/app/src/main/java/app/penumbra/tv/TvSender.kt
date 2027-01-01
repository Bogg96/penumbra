package app.penumbra.tv

import android.app.Activity
import android.app.AlertDialog
import android.net.wifi.WifiManager
import android.text.TextUtils.htmlEncode
import java.util.concurrent.ConcurrentHashMap
import java.io.*
import java.net.*
import java.util.UUID
import java.util.concurrent.Executors
import javax.xml.parsers.DocumentBuilderFactory
import org.w3c.dom.Element

private data class Renderer(val name:String, val endpoint:URL, val service:String, val ip:InetAddress) {
    fun send(action:String, args:String = "") {
        val conn = endpoint.openConnection() as HttpURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 3500
            conn.readTimeout = 6000
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setRequestProperty("Content-Type","text/xml; charset=utf-8")
            conn.setRequestProperty("SOAPAction","\"$service#$action\"")
            conn.outputStream.bufferedWriter().use {
                it.write("""<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:$action xmlns:u="$service"><InstanceID>0</InstanceID>$args</u:$action></s:Body></s:Envelope>""")
            }
            check(conn.responseCode in 200..299) { "TV rejected $action" }
        } finally { conn.disconnect() }
    }
}

private fun discover(a:Activity):List<Renderer> {
    val lock = a.applicationContext.getSystemService(WifiManager::class.java).createMulticastLock("Penumbra")
    val locations = linkedMapOf<InetAddress,URL>()
    lock.acquire()
    try {
        DatagramSocket().use { socket ->
            val msg = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n".toByteArray()
            repeat(2) { socket.send(DatagramPacket(msg,msg.size,InetAddress.getByName("239.255.255.250"),1900)) }
            socket.soTimeout = 400
            val end = android.os.SystemClock.elapsedRealtime()+2800
            while(android.os.SystemClock.elapsedRealtime()<end && locations.size<12) {
                val p = DatagramPacket(ByteArray(8192),8192)
                try { socket.receive(p) } catch (_:SocketTimeoutException) { continue }
                if (!p.address.isSiteLocalAddress) continue
                val line = String(p.data,0,p.length).lineSequence().firstOrNull { it.startsWith("location:",true) } ?: continue
                val url = runCatching { URL(line.substringAfter(':').trim()) }.getOrNull() ?: continue
                if(url.protocol=="http" && url.host==p.address.hostAddress) locations[p.address]=url
            }
        }
    } finally { lock.release() }
    return locations.mapNotNull { (ip,url) -> runCatching {
        val http = url.openConnection() as HttpURLConnection
        http.connectTimeout=1600
        http.readTimeout=2000
        http.instanceFollowRedirects=false
        val factory = DocumentBuilderFactory.newInstance().apply {
            isNamespaceAware=true
            isExpandEntityReferences=false
        }
        val bytes = http.inputStream.use { input ->
            val out=ByteArrayOutputStream()
            val buf=ByteArray(4096)
            while(true) {
                val n=input.read(buf)
                if(n<0) break
                require(out.size()+n<=524288)
                out.write(buf,0,n)
            }
            out.toByteArray()
        }
        require(!String(bytes).contains("<!DOCTYPE",true) && !bytes.contains(0.toByte()))
        val root=factory.newDocumentBuilder().parse(bytes.inputStream()).documentElement
        fun Element.field(k:String)=getElementsByTagNameNS("*",k).item(0)?.textContent?.trim().orEmpty()
        val services=root.getElementsByTagNameNS("*","service")
        val svc=(0 until services.length).map { services.item(it) as Element }.first {
            it.field("serviceType").matches(Regex("urn:schemas-upnp-org:service:AVTransport:[0-9]+"))
        }
        val endpoint=URL(url,svc.field("controlURL"))
        require(endpoint.host==url.host && endpoint.protocol=="http")
        Renderer(root.field("friendlyName").ifBlank { url.host },endpoint,svc.field("serviceType"),ip)
    }.getOrNull() }
}

// Only the selected renderer can read this single random URL.
private class Relay(host:String,val peer:String,val source:String,val mime:String) {
    val path="/"+UUID.randomUUID()
    private val listener=ServerSocket(0,8,InetAddress.getByName(host))
    val listeningPort get()=listener.localPort
    private val clients=ConcurrentHashMap.newKeySet<Socket>()
    private val pool=Executors.newFixedThreadPool(5)
    fun start() {
        pool.execute {
            while(!listener.isClosed) {
                val client=try { listener.accept() } catch (_:IOException) { break }
                if(client.inetAddress.hostAddress!=peer || clients.size>=4) { client.close(); continue }
                clients.add(client)
                try {
                    pool.execute {
                        try { client.use { serve(it) } } catch (_:IOException) {}
                        finally { clients.remove(client) }
                    }
                } catch (_:java.util.concurrent.RejectedExecutionException) { client.close() }
            }
        }
    }
    fun stop() {
        listener.close()
        clients.forEach { runCatching { it.close() } }
        pool.shutdownNow()
    }
    private fun serve(client:Socket) {
        client.soTimeout=8000
        val input=client.getInputStream().buffered()
        val header=StringBuilder()
        while(!header.endsWith("\r\n\r\n")) {
            val b=input.read()
            if(b<0 || header.length>=16384) return
            header.append(b.toChar())
        }
        val lines=header.toString().lines()
        val request=lines.first().split(" ")
        val method=request.first()
        if(method !in listOf("GET","HEAD") || request.getOrNull(1)!=path) return
        val range=lines.firstOrNull { it.startsWith("Range:",true) }?.substringAfter(':')?.trim()
        val output=client.getOutputStream()
        fun reply(code:Int,len:Long,span:String?=null) {
            val status=when(code) { 200->"OK"; 206->"Partial Content"; else->"Error" }
            val headers=buildString {
                append("HTTP/1.1 $code $status\r\nContent-Type: $mime\r\nConnection: close\r\n")
                append("Accept-Ranges: bytes\r\ntransferMode.dlna.org: Streaming\r\n")
                if(len>=0) append("Content-Length: $len\r\n")
                if(span!=null) append("Content-Range: $span\r\n")
                append("\r\n")
            }
            output.write(headers.toByteArray())
        }
        if(source.startsWith("/")) {
            FileInputStream(source).use { file ->
                val size=file.channel.size()
                val match=range?.let { Regex("bytes=([0-9]*)-([0-9]*)").matchEntire(it) }
                val end=match?.groupValues?.get(2)?.toLongOrNull()
                val start=match?.groupValues?.get(1)?.toLongOrNull() ?: (size-(end?:size)).coerceAtLeast(0)
                val last=if(match?.groupValues?.get(1).isNullOrEmpty()) size-1 else minOf(end?:size,size-1)
                if(start>last) { reply(416,0,"bytes */$size"); return }
                var left=last-start+1
                if(match==null) reply(200,left) else reply(206,left,"bytes $start-$last/$size")
                if(method=="HEAD") return
                file.channel.position(start)
                val buf=ByteArray(65536)
                while(left>0) {
                    val n=file.read(buf,0,minOf(left,65536L).toInt())
                    if(n<0) break
                    output.write(buf,0,n)
                    left-=n
                }
            }
        } else {
            val c=URL(source).openConnection() as HttpURLConnection
            try {
                c.connectTimeout=8000
                c.readTimeout=60000
                c.requestMethod=method
                c.setRequestProperty("Accept-Encoding","identity")
                if(range!=null && range.matches(Regex("bytes=[0-9]*-[0-9]*"))) c.setRequestProperty("Range",range)
                if(c.responseCode !in listOf(200,206)) { reply(502,0); return }
                reply(c.responseCode,c.contentLengthLong,c.getHeaderField("Content-Range"))
                if(method=="GET") c.inputStream.use { it.copyTo(output,65536) }
            } finally { c.disconnect() }
        }
    }
}

class TvSender(private val a:Activity) {
    private val worker=Executors.newSingleThreadExecutor()
    private var relay:Relay?=null
    private var tv:Renderer?=null
    private fun ui(block:()->Unit) = a.runOnUiThread { if(!a.isDestroyed && !a.isFinishing) block() }
    private fun stop() {
        relay?.stop()
        relay=null
        tv?.let { runCatching { it.send("Stop") } }
        tv=null
    }
    fun close() { worker.execute { stop() }; worker.shutdown() }
    fun choose(source:String,title:String,filename:String,started:()->Unit) {
        fun task(block:()->Unit) = worker.execute {
            try { block() } catch(e:Exception) {
                ui { android.widget.Toast.makeText(a,e.message?:"TV connection failed",1).show() }
            }
        }
        fun controls(r:Renderer) {
            AlertDialog.Builder(a).setTitle(r.name).setItems(arrayOf("Play","Pause","Stop casting")) { _,i ->
                task { when(i) { 0->r.send("Play","<Speed>1</Speed>"); 1->r.send("Pause"); else->stop() } }
            }.show()
        }
        task {
            val current=tv
            if(current!=null) { ui { controls(current) }; return@task }
            require(source.startsWith("/") || source.startsWith("http://") || source.startsWith("https://")) { "Open the video from Files or a direct link to cast" }
            ui { android.widget.Toast.makeText(a,"Looking for TVs on Wi-Fi…",0).show() }
            val list=discover(a)
            check(list.isNotEmpty()) { "No DLNA TVs found. Check Wi-Fi and TV media sharing." }
            ui {
                AlertDialog.Builder(a).setTitle("Play on TV").setItems(list.map { it.name }.toTypedArray()) { _,i ->
                    task {
                        val r=list[i]
                        val host=DatagramSocket().use { it.connect(r.ip,1900); it.localAddress.hostAddress!! }
                        val mime=when(filename.substringAfterLast('.').lowercase()) {
                            "mkv"->"video/x-matroska"
                            "avi"->"video/x-msvideo"
                            "webm"->"video/webm"
                            "ts","m2ts"->"video/mp2t"
                            else->"video/mp4"
                        }
                        stop()
                        val server=Relay(host,r.ip.hostAddress!!,source,mime)
                        server.start()
                        relay=server
                        val url="http://$host:${server.listeningPort}${server.path}"
                        val meta="""<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="1" parentID="0" restricted="1"><dc:title>${htmlEncode(title)}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:$mime:*">$url</res></item></DIDL-Lite>"""
                        try {
                            r.send("SetAVTransportURI","<CurrentURI>$url</CurrentURI><CurrentURIMetaData>${htmlEncode(meta)}</CurrentURIMetaData>")
                            r.send("Play","<Speed>1</Speed>")
                            tv=r
                            ui { started(); controls(r) }
                        } catch(e:Exception) { stop(); throw e }
                    }
                }.show()
            }
        }
    }
}
