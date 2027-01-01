import re, subprocess, time, xml.etree.ElementTree as ET
def shell(*args):
    return subprocess.check_output(['adb','shell',*map(str,args)],text=True)
def find(label, tap=False):
    for _ in range(4):
        time.sleep(1)
        shell('uiautomator','dump','/sdcard/test.xml')
        root=ET.fromstring(shell('cat','/sdcard/test.xml'))
        labels=[]
        for node in root.iter('node'):
            labels.extend([node.get('text'),node.get('content-desc')])
            if label in labels[-2:]:
                x,y,r,b=map(int,re.findall(r'\d+',node.get('bounds')))
                print(label,x,y,r,b,flush=True)
                if tap: shell('input','tap',(x+r)//2,(y+b)//2)
                return
    raise AssertionError((label,labels))
find('Menu',True)
find('Files')
shell('input','keyevent',4)
find('Settings',True)
find('Screen and HDR',True)
find('HDR playback')
for n in [1,0]:
    shell('settings','put','system','user_rotation',n)
    time.sleep(2)
    find('HDR playback')
    shell('uiautomator','dump','/sdcard/test.xml')
    root=ET.fromstring(shell('cat','/sdcard/test.xml'))
    x,y,r,b=map(int,re.findall(r'\d+',root.find('node').get('bounds')))
    assert (r-x>b-y)==bool(n),(r,b)
find('All settings',True)
find('General',True)
find('Continue where I stopped',True)
find('Seek step (seconds)',True)
find('Apply',True)
print('Phone navigation, rotation and touch settings passed')
