# Writes PNGs with colour profiles of every kind that is read. Needs Pillow. Usage: python3 profiles.py <dir>
import struct, sys, math, random
from PIL import Image
out=sys.argv[1]
def s15(v): return struct.pack('>i', round(v*65536))
def xyz(v): return b'XYZ \0\0\0\0'+b''.join(map(s15,v))
def curv(t):
    return b'curv\0\0\0\0'+struct.pack('>I',len(t))+b''.join(struct.pack('>H',x) for x in t)
def para(k,v): return b'para\0\0\0\0'+struct.pack('>HH',k,0)+b''.join(map(s15,v))
D50=(0.9642,1.0,0.8249)
def profile(tags,space,pcs,ver,intent=0):
    data=b'';dir=b'';n=len(tags);off=128+4+12*n;seen={}
    for name,d in tags:
        d=d+b'\0'*(-len(d)%4)
        if d in seen: o=seen[d]
        else:
            o=off+len(data);data+=d;seen[d]=o
        dir+=name+struct.pack('>II',o,len(d))
    size=off+len(data)
    h=struct.pack('>I',size)+b'\0\0\0\0'+bytes([ver,0x20 if ver==2 else 0x30,0,0])+b'mntr'+space+pcs
    h+=struct.pack('>6H',2026,1,1,0,0,0)+b'acsp'+b'\0'*4+b'\0'*4+b'\0'*4+b'\0'*4+b'\0'*8+struct.pack('>I',intent)+b''.join(map(s15,D50))+b'\0'*4
    h=h.ljust(128,b'\0')
    return h+struct.pack('>I',n)+dir+data
P3=[(0.5151,0.2412,-0.0011),(0.2920,0.6922,0.0419),(0.1571,0.0666,0.7841)]
ADOBE=[(0.6097,0.3111,0.0195),(0.2053,0.6257,0.0609),(0.1492,0.0632,0.7446)]
def matrix(c,trc,ver,intent=0):
    return profile([(b'wtpt',xyz(D50))]+[(n,xyz(v)) for n,v in zip([b'rXYZ',b'gXYZ',b'bXYZ'],c)]+[(n,trc) for n in [b'rTRC',b'gTRC',b'bTRC']],b'RGB ',b'XYZ ',ver,intent)
srgbp=para(3,[2.4,1/1.055,0.055/1.055,1/12.92,0.04045])
def eotf(x): return x**2.2
def lab(X,Y,Z):
    f=lambda t: t**(1/3) if t>(24/116)**3 else t*841/108+16/116
    a,b,c=f(X/D50[0]),f(Y/D50[1]),f(Z/D50[2])
    return 116*b-16,500*(a-b),200*(b-c)
def rgb2xyz(r,g,b,floor=0.0):
    l=[eotf(x)*(1-floor)+floor for x in (r,g,b)]
    return [sum(ADOBE[k][i]*l[k] for k in range(3)) for i in range(3)]
def clut(n,enc,floor):
    o=[]
    for r in range(n):
        for g in range(n):
            for b in range(n): o+=enc(rgb2xyz(r/(n-1),g/(n-1),b/(n-1),floor))
    return o
clip=lambda v,m:max(0,min(m,round(v)))
def enc8(c):
    L,a,b=lab(*c);return [clip(L*2.55,255),clip(a+128,255),clip(b+128,255)]
def enc16v2(c):
    L,a,b=lab(*c);return [clip(L*652.8,65535),clip((a+128)*256,65535),clip((b+128)*256,65535)]
def enc16v4(c):
    L,a,b=lab(*c);return [clip(L*655.35,65535),clip((a+128)*257,65535),clip((b+128)*257,65535)]
def encxyz(c): return [clip(v*32768,65535) for v in c]
ident=b''.join(s15(1.0 if i%4==0 else 0) for i in range(9))
def mft1(n,floor):
    t=bytes(range(256))*3
    return b'mft1\0\0\0\0'+bytes([3,3,n,0])+ident+t+bytes(clut(n,enc8,floor))+t
def mft2(n,enc,floor):
    t=struct.pack('>2H',0,65535)*3
    return b'mft2\0\0\0\0'+bytes([3,3,n,0])+ident+struct.pack('>HH',2,2)+t+b''.join(struct.pack('>H',v) for v in clut(n,enc,floor))+t
def mab(n,floor):
    idc=curv([])
    a=(para(0,[1.0])+b'')*3
    c=bytes([n,n,n])+b'\0'*13+bytes([2,0,0,0])+b''.join(struct.pack('>H',v) for v in clut(n,enc16v4,floor))
    c+=b'\0'*(-len(c)%4)
    m=s15(1)+s15(0)+s15(0)+s15(0)+s15(1)+s15(0)+s15(0)+s15(0)+s15(1)+s15(0.01)+s15(0)+s15(0)
    b=idc*3
    o=32;parts=b;ob=o;om=o+len(parts);parts+=m;omc=o+len(parts);parts+=idc*3;oc=o+len(parts);parts+=c;oa=o+len(parts);parts+=a
    return b'mAB \0\0\0\0'+bytes([3,3,0,0])+struct.pack('>5I',ob,om,omc,oc,oa)+parts
def table(tag,pcs,ver,intent=0): return profile([(b'wtpt',xyz(D50)),(b'A2B0',tag)],b'RGB ',pcs,ver,intent)
gam=curv([round(2.2*256)])
tab=curv([round((i/63)**1.8*65535) for i in range(64)])
ps={'p3':matrix(P3,srgbp,4),'adobe':matrix(ADOBE,gam,2),'tab':matrix(ADOBE,tab,2,1),'identity':matrix(P3,curv([]),2),
 'abs':matrix(P3,srgbp,4,3),
 'mft1':table(mft1(17,0),b'Lab ',2),'mft2':table(mft2(17,enc16v2,0),b'Lab ',2),'mft2black':table(mft2(17,enc16v2,0.02),b'Lab ',2),
 'mft2xyz':table(mft2(17,encxyz,0),b'XYZ ',2),'mab':table(mab(17,0.0),b'Lab ',4),'mabblack':table(mab(17,0.01),b'Lab ',4)}
random.seed(1)
im=Image.new('RGB',(64,64))
im.putdata([(x*4,y*4,(x*y)%256) if (x+y)%2 else tuple(random.randrange(256) for _ in range(3)) for y in range(64) for x in range(64)])
for n,p in ps.items(): im.save(f'{out}/{n}.png',icc_profile=p)
g=im.convert('L')
g.save(f'{out}/gray.png',icc_profile=profile([(b'wtpt',xyz(D50)),(b'kTRC',curv([round(1.8*256)]))],b'GRAY',b'XYZ ',2))
im.save(f'{out}/wrongspace.png',icc_profile=profile([(b'kTRC',gam)],b'GRAY',b'XYZ ',2))
a=im.convert('RGBA');a.putalpha(g);a.save(f'{out}/alpha.png',icc_profile=ps['p3'])
im.save(f'{out}/broken.png',icc_profile=ps['p3'][:-4])
